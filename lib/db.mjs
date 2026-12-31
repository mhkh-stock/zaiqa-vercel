// Vercel + Neon Postgres wiring. DATABASE_URL set in Vercel env (Neon pooled URL).
// Schema is ensured on first DB use per cold start (idempotent DDL from
// lib/schema-sql.mjs, generated from db/migrations/; seed runs once behind
// the _schema_seed marker), so a fresh Neon database works without anyone
// running scripts/migrate.mjs by hand. That manual step was the live 500:
// every DB-backed endpoint hit missing tables while /health (no DB) was 200.
import pg from 'pg';
import { createPgStore } from './store-pg.mjs';
import { DDL_SQL, SEED_SQL } from './schema-sql.mjs';

export function connectionString(env = process.env) {
  // Neon/Vercel integrations have used several names; accept them all.
  return env.DATABASE_URL || env.POSTGRES_URL || env.POSTGRES_PRISMA_URL
    || env.NEON_DATABASE_URL || '';
}

// Idempotent: safe on an empty DB, on a hand-migrated DB (seed inserts are
// conflict/NOT EXISTS guarded), and on every cold start. Seed is exactly
// the package design seed (SAMPLE/EXAMPLE labelled where applicable);
// nothing is invented here.
export async function ensureSchema(query) {
  // Existence first: create only what is missing (also avoids re-running
  // DDL on every cold start once the schema is in place).
  const { rows: existing } = await query(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema='public' AND table_name IN ('vendors','_schema_seed','uploads_blob')`);
  const have = new Set(existing.map(r => r.table_name));
  if (!have.has('uploads_blob')) await query(`CREATE TABLE uploads_blob(
    key TEXT PRIMARY KEY, mime TEXT, kind TEXT, data BYTEA NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now())`);
  if (!have.has('_schema_seed')) await query(`CREATE TABLE _schema_seed(
    name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  const { rows } = await query(`SELECT name FROM _schema_seed WHERE name='init'`);
  const seeded = rows.length > 0;
  // Sentinel table present => schema already applied (by us or by hand);
  // skip DDL. Seed still runs once if the marker is absent, guarded
  // against duplicates. A partially-dropped schema is not healed here;
  // scripts/migrate.mjs remains the manual repair path.
  // DDL is fully IF NOT EXISTS, so run it on every cold start: a partial
  // schema heals itself and new index migrations reach existing databases
  // without a manual migrate step.
  await query(DDL_SQL);
  await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_token_hash TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_expires_at TIMESTAMPTZ;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_attempts INTEGER NOT NULL DEFAULT 0`);
  if (!seeded) {
    if (SEED_SQL.trim()) await query(SEED_SQL);
    await query(`INSERT INTO _schema_seed(name) VALUES('init') ON CONFLICT DO NOTHING`);
  }
}

// Serverless pool sizing (v1.4.43): every warm Vercel instance holds its
// own pool, so per-instance max must stay tiny — total connections =
// instances x max. Neon free tier has a small compute connection budget;
// the POOLED endpoint (-pooler host, PgBouncer transaction mode) is what
// absorbs bursts, so DATABASE_URL in Vercel must be the pooled URL.
// max=2 still allows one transaction + one parallel read per instance;
// excess requests queue briefly in-process instead of opening sockets
// that get refused by the database. PG_POOL_MAX may raise it to at most
// 5 on a paid tier. Timeouts keep a hung query from holding a function
// (and its pool slot) until the platform kills it: 15s statement cap on
// normal queries, longer only inside the schema-ensure transaction.
export function poolConfig(env = process.env) {
  let url = connectionString(env);
  // pg lets sslmode/ssl params in the URL override config.ssl
  // (sslmode=no-verify would silently disable verification, and
  // sslmode=require would override the DB_SSL_INSECURE opt-out).
  // Strip them so the ssl object below is the only TLS switch;
  // sslmode=disable (local dev DB) is honoured as no-TLS.
  let sslDisabled = false;
  try {
    const u = new URL(url);
    sslDisabled = u.searchParams.get('sslmode') === 'disable';
    for (const k of ['sslmode', 'uselibpqcompat', 'ssl']) u.searchParams.delete(k);
    url = u.toString();
  } catch { /* unparsable/empty: pass through, getPool errors honestly */ }
  const max = Math.min(5, Math.max(1, Math.floor(Number(env.PG_POOL_MAX)) || 2));
  return {
    connectionString: url, max, min: 0,
    connectionTimeoutMillis: 5000, idleTimeoutMillis: 10000,
    statement_timeout: 15000, query_timeout: 20000,
    lock_timeout: 5000, idle_in_transaction_session_timeout: 20000,
    keepAlive: true, maxUses: 1000,
    // Verify the DB server certificate by default; only an explicit
    // DB_SSL_INSECURE=1 opt-out (e.g. a local/self-signed dev DB)
    // disables verification. sslmode=disable still means no TLS.
    ssl: sslDisabled ? false
      : { rejectUnauthorized: env.DB_SSL_INSECURE !== '1' },
  };
}
let pool = null, store = null, ready = null;
function getPool() {
  if (!pool) {
    if (!connectionString()) throw new Error('DATABASE_URL not set');
    pool = new pg.Pool(poolConfig());
    // An idle-client error (Neon restart / scale-to-zero wake) must never
    // crash the function process; the pool drops that client itself.
    pool.on('error', (e) => console.error('pg pool error', e.code || e.message));
  }
  return pool;
}

// Run ensureSchema once per instance, under an advisory lock so concurrent
// cold starts on other instances cannot race the DDL/seed. A failure clears
// the cached promise so the next request retries instead of staying poisoned.
function ensureOnce() {
  if (!ready) {
    ready = (async () => {
      const client = await getPool().connect();
      try {
        await client.query('BEGIN');
        // First-time index builds on grown tables may legitimately take
        // longer than the 15s request cap; schema work gets 60s, and a
        // 10s lock wait so cold starts queue behind each other briefly
        // instead of failing while another instance applies DDL.
        await client.query("SET LOCAL statement_timeout='60s'");
        await client.query("SET LOCAL lock_timeout='10s'");
        await client.query('SELECT pg_advisory_xact_lock(741852967)');
        await ensureSchema((t, p) => client.query(t, p));
        await client.query('COMMIT');
      } catch (e) {
        try { await client.query('ROLLBACK'); } catch { /* already closed */ }
        throw e;
      } finally {
        client.release();
      }
    })().catch((e) => { ready = null; throw e; });
  }
  return ready;
}

const TRANSIENT = new Set(['ECONNRESET','ECONNREFUSED','ETIMEDOUT','EPIPE',
  '57P01','57P03','08000','08003','08006','08001','08004']);
async function query(text, params) {
  await ensureOnce();
  try {
    return await getPool().query(text, params);
  } catch (e) {
    // One retry for READS only after a dropped connection (Neon
    // scale-to-zero / pooler restart). Writes are never blindly retried:
    // the first attempt may have committed before the socket died, and
    // a duplicate write is worse than an honest error the caller sees.
    if (!TRANSIENT.has(e.code) || !/^\s*(SELECT|WITH)\b/i.test(String(text))) throw e;
    await new Promise(r => setTimeout(r, 150));
    return getPool().query(text, params);
  }
}

// Real multi-write transaction on one pooled client. fn receives a
// query function bound to that client; any throw rolls everything back
// (no half-written order/payment/vendor). SET LOCAL caps keep a stuck
// transaction from holding row locks against everyone else.
export async function withTransaction(fn) {
  await ensureOnce();
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL statement_timeout='20s'");
    await client.query("SET LOCAL lock_timeout='5s'");
    const out = await fn((t, p) => client.query(t, p));
    await client.query('COMMIT');
    return out;
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch { /* already closed */ }
    throw e;
  } finally {
    client.release();
  }
}

export function getStore() {
  if (!store) store = createPgStore(query, withTransaction);
  return store;
}

// Upload bytes in Postgres (replaces Netlify Blobs; same set/get interface).
export async function getBlobStore() {
  await ensureOnce();
  return {
    async set(key, bytes, opts = {}) {
      await query(`INSERT INTO uploads_blob(key,mime,kind,data) VALUES($1,$2,$3,$4)
        ON CONFLICT(key) DO UPDATE SET mime=EXCLUDED.mime,kind=EXCLUDED.kind,data=EXCLUDED.data`,
        [key, opts.metadata?.mime || null, opts.metadata?.kind || null, Buffer.from(bytes)]);
    },
    async get(key) {
      const r = await query('SELECT data FROM uploads_blob WHERE key=$1', [key]);
      if (!r.rows.length) return null;
      const d = r.rows[0].data;
      return d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength);
    },
    async delete(key) { await query('DELETE FROM uploads_blob WHERE key=$1', [key]); },
  };
}
