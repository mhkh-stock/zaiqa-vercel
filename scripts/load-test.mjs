// Synthetic load test — pg-mem in-process ONLY, never touches production.
// Seeds a grown catalogue (200 vendors / 2,000 dishes / 5,000 orders /
// 2,000 reviews), then hammers the hot public paths concurrently and
// checks data integrity (duplicate order submissions collapse to one).
// Run: node scripts/load-test.mjs
// Honest limits: pg-mem is not Postgres and this VM is not Vercel/Neon;
// numbers prove query-count/algorithmic behaviour (no N+1 blow-up, caps
// hold, no errors under concurrency), not production latency.
import fs from 'node:fs'; import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHandler } from '../lib/core.mjs';
import { createPgStore } from '../lib/store-pg.mjs';

const DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const pgMem = await import('pg-mem');
const db = pgMem.newDb();
const pool = new (db.adapters.createPg().Pool)();
for (const f of fs.readdirSync(path.join(DIR, 'db/migrations')).filter(x => x.endsWith('.sql')).sort())
  await pool.query(fs.readFileSync(path.join(DIR, 'db/migrations', f), 'utf8'));

const CITIES = ['Peshawar', 'Karachi', 'Lahore', 'Islamabad', 'Multan'];
const CATS = ['Desi', 'BBQ', 'Karahi', 'Fast Food', 'Sweets', 'Chinese', 'Bakery', 'Beverages'];
const future = new Date(Date.now() + 90 * 86400_000).toISOString();
const past = new Date(Date.now() - 86400_000).toISOString();

// Bulk seed with multi-row INSERTs (fast, synthetic data only).
async function bulk(table, cols, rows) {
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200);
    const vals = chunk.map((r, j) =>
      '(' + cols.map((_, k) => '$' + (j * cols.length + k + 1)).join(',') + ')').join(',');
    await pool.query(`INSERT INTO ${table} (${cols.join(',')}) VALUES ${vals}`,
      chunk.flat());
  }
}
const vendorRows = [];
for (let i = 1; i <= 200; i++)
  vendorRows.push([`Load Vendor ${i}`, `load-vendor-${i}`, CATS[i % 8], CITIES[i % 5],
    '03001234567', 'approved', 1, 1, 100, 0, 'Premium', future, past, 0]);
await bulk('vendors',
  ['name', 'slug', 'category', 'city', 'delivery_phone', 'status', 'open',
   'delivery_enabled', 'delivery_fee_pkr', 'min_order_pkr', 'subscription_plan',
   'subscription_expires_at', 'approved_at', 'is_demo'], vendorRows);
const { rows: vids } = await pool.query(
  "SELECT id FROM vendors WHERE slug LIKE 'load-vendor-%' ORDER BY id");
const ids = vids.map(r => r.id);
const hourRows = [];
for (const id of ids) for (let d = 0; d < 7; d++) hourRows.push([id, d, '00:00', '23:59', 0]);
await bulk('vendor_hours', ['vendor_id', 'day_of_week', 'open_time', 'close_time', 'closed'], hourRows);
const menuRows = [];
for (const id of ids) for (let i = 0; i < 10; i++)
  menuRows.push([id, `Dish ${i} Karahi`, 500 + i * 50, 'Desi', 1]);
await bulk('menu_items', ['vendor_id', 'name', 'price_pkr', 'category', 'available'], menuRows);
const orderRows = [];
for (let i = 0; i < 5000; i++)
  orderRows.push([ids[i % ids.length], 'Load Customer', '03001234567',
    'House 1 Street 2 Load City', 'Cash on Delivery', '[]', 500, 100, 600,
    i % 3 ? 'delivered' : 'sent_to_whatsapp']);
await bulk('order_intents',
  ['vendor_id', 'customer_name', 'customer_phone', 'delivery_address',
   'payment_method', 'items_json', 'items_total_pkr', 'delivery_fee_pkr',
   'grand_total_pkr', 'status'], orderRows);
const cust = (await pool.query(
  "INSERT INTO users (name,email,role,status,password_hash,salt) VALUES ('Load Cust','loadcust@example.com','customer','active','x','y') RETURNING id")).rows[0];
const reviewRows = [];
for (let i = 0; i < 2000; i++)
  reviewRows.push([ids[i % ids.length], cust.id, 5, 5, 4, 5, 'good', 'active']);
await bulk('reviews',
  ['vendor_id', 'customer_id', 'food', 'hygiene', 'value_rating', 'overall', 'comment', 'status'],
  reviewRows);

let queryCount = 0;
const countingQuery = (t, p) => { queryCount++; return pool.query(t, p); };
// pg-mem pool clients do not isolate transactions; the load test uses
// the sequential fallback (production: lib/db.mjs withTransaction).
const store = createPgStore(countingQuery);
const handler = createHandler({ store, env: { NODE_ENV: 'production' } });

async function hit(pathname, opts = {}) {
  const t0 = performance.now();
  const res = await handler(new Request('http://load.local' + pathname, opts));
  const body = await res.json().catch(() => ({}));
  return { status: res.status, ms: performance.now() - t0, body };
}
function stats(name, results) {
  const ms = results.map(r => r.ms).sort((a, b) => a - b);
  const ok = results.filter(r => r.status < 400).length;
  console.log(`${name}: n=${results.length} ok=${ok} errors=${results.length - ok} ` +
    `p50=${ms[Math.floor(ms.length / 2)].toFixed(1)}ms ` +
    `p95=${ms[Math.floor(ms.length * 0.95)].toFixed(1)}ms max=${ms[ms.length - 1].toFixed(1)}ms`);
  return ok;
}
let failures = 0;
const expect = (name, cond, extra = '') => {
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' ' + extra : ''));
  if (!cond) failures++;
};

// 1) Public vendor list, 50 concurrent (was ~600 queries/request pre-batch)
queryCount = 0;
let rs = await Promise.all(Array.from({ length: 50 }, () => hit('/api/vendors')));
expect('vendors list all 200', stats('GET /api/vendors x50 concurrent', rs) === 50);
expect('vendors list returns capped page', rs[0].body.vendors.length === 200
  && rs[0].body.total >= 200, `count=${rs[0].body.count} total=${rs[0].body.total}`);
console.log(`  queries for 50 list requests: ${queryCount} (${(queryCount / 50).toFixed(1)}/request)`);
expect('vendors list query count bounded (no N+1)', queryCount / 50 <= 10);

// 2) Search + city filter + pagination
rs = await Promise.all(Array.from({ length: 30 }, (_, i) =>
  hit(`/api/vendors?q=karahi&city=${CITIES[i % 5]}&limit=20&offset=${(i % 3) * 20}`)));
expect('vendors search/filter/page all 200', stats('GET /api/vendors?q&city&page x30', rs) === 30);

// 3) Vendor detail + categories + AI home
rs = await Promise.all(Array.from({ length: 30 }, (_, i) =>
  hit(`/api/vendors/load-vendor-${(i % 200) + 1}`)));
expect('vendor detail all 200', stats('GET /api/vendors/:slug x30', rs) === 30);
rs = await Promise.all(Array.from({ length: 20 }, () => hit('/api/categories?city=Lahore')));
expect('categories all 200', stats('GET /api/categories x20', rs) === 20);
rs = await Promise.all(Array.from({ length: 10 }, () => hit('/api/ai/home?city=Lahore')));
expect('ai home all 200', stats('GET /api/ai/home x10', rs) === 10);

// 4) Concurrent duplicate order submissions: same client_request_id must
//    collapse to exactly ONE order row (unique index + idempotent reply).
const { rows: menu } = await pool.query(
  'SELECT id FROM menu_items WHERE vendor_id=$1 LIMIT 1', [ids[0]]);
const orderBody = JSON.stringify({
  vendor_id: ids[0], customer_name: 'Load Customer',
  customer_phone: '03001234567', delivery_address: 'House 1 Street 2 Load City',
  payment_method: 'Cash on Delivery',
  items: [{ menu_item_id: menu[0].id, qty: 2 }],
  client_request_id: 'load-test-dup-0001',
});
const before = await store.count('order_intents', { vendor_id: ids[0] });
rs = await Promise.all(Array.from({ length: 20 }, (_, i) =>
  hit('/api/order-intents', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.0.0.${i + 1}` },
    body: orderBody,
  })));
stats('POST /api/order-intents duplicate x20 concurrent', rs);
const after = await store.count('order_intents', { vendor_id: ids[0] });
expect('duplicate orders collapse to one row', after - before === 1,
  `before=${before} after=${after}`);
expect('duplicate replies are 200/201, no 500s',
  rs.every(r => r.status === 200 || r.status === 201),
  rs.map(r => r.status).join(','));

// 5) Distinct orders concurrently all land, none lost.
rs = await Promise.all(Array.from({ length: 30 }, (_, i) =>
  hit('/api/order-intents', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.0.1.${i + 1}` },
    body: JSON.stringify({ ...JSON.parse(orderBody), client_request_id: `load-test-distinct-${i}` }),
  })));
stats('POST /api/order-intents distinct x30 concurrent', rs);
const final = await store.count('order_intents', { vendor_id: ids[0] });
expect('all distinct orders recorded, none lost', final - after === 30,
  `after=${after} final=${final}`);

console.log(failures ? `\nLOAD TEST: ${failures} FAILURE(S)` : '\nLOAD TEST: ALL PASS');
await pool.end();
process.exit(failures ? 1 : 0);
