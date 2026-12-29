// Apply db/migrations/*.sql once each, tracked in _migrations.
// Safe to re-run: already-applied files are skipped, and a database that
// was bootstrapped by the app itself (vendors table present, no tracking
// rows yet) is baselined instead of re-running CREATE TABLE and failing.
// Usage: DATABASE_URL=... node scripts/migrate.mjs
import fs from 'node:fs'; import path from 'node:path';
import pg from 'pg';
if (!process.env.DATABASE_URL) { console.error('DATABASE_URL is not set'); process.exit(1); }
const dir = new URL('../db/migrations/', import.meta.url).pathname;
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL.includes('sslmode=disable') ? false : { rejectUnauthorized: false } });
const client = await pool.connect();
try {
  await client.query(`CREATE TABLE IF NOT EXISTS _migrations(
    name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  const { rows: appliedRows } = await client.query('SELECT name FROM _migrations');
  const applied = new Set(appliedRows.map(r => r.name));
  if (!applied.size) {
    const { rows } = await client.query(
      `SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='vendors'`);
    if (rows.length) {
      // App-bootstrapped DB: schema + seed already live. Baseline the
      // init/reset files; index file is IF NOT EXISTS so it still runs.
      for (const f of ['20261211210000_init.sql', '20261229153000_password_reset.sql']) {
        await client.query('INSERT INTO _migrations(name) VALUES($1) ON CONFLICT DO NOTHING', [f]);
        applied.add(f);
      }
      console.log('existing database detected — baselined init migrations');
    }
  }
  for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.sql')).sort()) {
    if (applied.has(f)) { console.log('skip (applied)', f); continue; }
    console.log('applying', f);
    await client.query('BEGIN');
    try {
      await client.query(fs.readFileSync(path.join(dir, f), 'utf8'));
      await client.query('INSERT INTO _migrations(name) VALUES($1)', [f]);
      await client.query('COMMIT');
    } catch (e) { await client.query('ROLLBACK'); throw e; }
  }
  console.log('migrations done');
} finally { client.release(); await pool.end(); }
