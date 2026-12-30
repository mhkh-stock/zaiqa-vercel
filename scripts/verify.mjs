// Build-time verification for Vercel (Zaiqa): required files,
// Vercel config, package scripts, JS syntax, migrations, no secrets,
// secret scan. Runs as `npm run build` - the Vercel build command,
// so no build-command override is needed. All public assets are
// text SVG (favicon.svg, icon.svg, bg.svg) so every file ships
// through the same UTF-8 push path - no binary uploads.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const required = [
  'public/index.html',
  'public/app.js',
  'public/styles.css',
  'public/favicon.svg',
  'public/icon.svg',
  'public/bg.svg',
  'public/placeholder.svg',
  'public/sw.js',
  'public/update.js',
  'public/site.webmanifest',
  'public/icon-192.svg',
  'public/icon-512.svg',
  'public/icon-maskable.svg',
  'public/screenshot-home.svg',
  'public/screenshot-vendor.svg',
  'public/screenshot-wide.svg',
  'public/privacy.html',
  'public/404.html',
  'public/terms.html',
  'public/delete-account.html',
  'docs/STORE-READINESS.md',
  'docs/STORE-LISTING.md',
  'lib/core.mjs',
  'lib/store-pg.mjs',
  'lib/memory-store.mjs',
  'lib/schema.mjs',
  'lib/db.mjs',
  'lib/adapter.mjs',
  'api/auth/[b].mjs',
  'api/vendors/[b].mjs',
  'api/notifications/[b].mjs',
  'api/manager/[b].mjs',
  'api/admin/[b].mjs',
  'api/reviews/[b]/[c].mjs',
  'api/admin/[b]/[c].mjs',
  'api/manager/[b]/[c].mjs',
  'api/admin/[b]/[c]/[d].mjs',
  'api/manager/[b]/[c]/[d].mjs',
  'api/[...path].mjs',
  'vercel.json',
  'package.json',
  'README.md',
  'BACKUP.md',
  'scripts/verify.mjs',
  'scripts/gen-png-assets.mjs',
  'scripts/migrate.mjs',
  'test.mjs',
];
let failed = false;
for (const f of required) {
  if (!fs.existsSync(path.join(DIR, f))) { console.error('MISSING ' + f); failed = true; }
}

// Vercel Function adapter: must exist and export the Node req/res handler
// wired to the app's web-standard core handler.
const adapterPath = path.join(DIR, 'lib/adapter.mjs');
if (fs.existsSync(adapterPath)) {
  const adapter = fs.readFileSync(adapterPath, 'utf8');
  for (const needle of ['createHandler', 'export default']) {
    if (!adapter.includes(needle)) {
      console.error('API ADAPTER BROKEN: lib/adapter.mjs missing ' + needle); failed = true;
    }
  }
}

// Database migrations live in db/migrations/ (applied to Neon Postgres).
let migrations = [];
const migDir = path.join(DIR, 'db/migrations');
if (!fs.existsSync(migDir)) { console.error('MISSING db/migrations/'); failed = true; }
else {
  migrations = fs.readdirSync(migDir).filter((f) => f.endsWith('.sql'));
  if (!migrations.length) { console.error('MISSING database migration in db/migrations/'); failed = true; }
}

// vercel.json must be valid JSON with the Function, health rewrite and
// security headers this app relies on.
try {
  const vc = JSON.parse(fs.readFileSync(path.join(DIR, 'vercel.json'), 'utf8'));
  const fn = vc.functions && vc.functions['api/[...path].mjs'];
  if (!fn || !(fn.maxDuration > 0)) {
    console.error('vercel.json: functions["api/[...path].mjs"].maxDuration missing'); failed = true;
  }
  if (!Array.isArray(vc.regions) || !vc.regions.length) {
    console.error('vercel.json: regions missing'); failed = true;
  }
  const health = (vc.rewrites || []).some(
    (r) => r.source === '/health' && r.destination === '/api/health');
  if (!health) { console.error('vercel.json: /health -> /api/health rewrite missing'); failed = true; }
  const headerKeys = (vc.headers || []).flatMap((h) => (h.headers || []).map((x) => x.key));
  for (const key of ['X-Content-Type-Options', 'X-Frame-Options', 'Referrer-Policy']) {
    if (!headerKeys.includes(key)) { console.error('vercel.json: security header missing: ' + key); failed = true; }
  }
} catch (e) {
  console.error('vercel.json INVALID: ' + e.message); failed = true;
}

// PWA manifest (v1.3.2 store readiness): installability fields, icon and
// screenshot files present, no related native app claimed. The PWA
// lists ITSELF as a webapp related application (v1.4.41) so
// getInstalledRelatedApps() can report an installed Zaiqa and the
// Download options can disappear; prefer_related_applications stays
// false, so install prompts still offer this web app itself.
try {
  const mf = JSON.parse(fs.readFileSync(path.join(DIR, 'public/site.webmanifest'), 'utf8'));
  for (const k of ['name','short_name','description','lang','dir','start_url','scope',
                   'display','theme_color','background_color','categories','icons',
                   'screenshots','shortcuts']) {
    if (!mf[k] || (Array.isArray(mf[k]) && !mf[k].length)) {
      console.error('site.webmanifest: missing ' + k); failed = true;
    }
  }
  if (mf.prefer_related_applications !== false) {
    console.error('site.webmanifest: prefer_related_applications must be false'); failed = true;
  }
  const relApps = mf.related_applications || [];
  if (!relApps.some((a) => a.platform === 'webapp' && String(a.url || '').endsWith('/site.webmanifest'))) {
    console.error('site.webmanifest: related_applications must list this PWA (webapp + manifest URL) for installed detection'); failed = true;
  }
  if (relApps.some((a) => a.platform !== 'webapp')) {
    console.error('site.webmanifest: no related native app may be claimed'); failed = true;
  }
  const icons = mf.icons || [];
  if (!icons.some((i) => i.sizes === '192x192')) { console.error('site.webmanifest: no 192x192 icon'); failed = true; }
  if (!icons.some((i) => i.sizes === '512x512')) { console.error('site.webmanifest: no 512x512 icon'); failed = true; }
  if (!icons.some((i) => i.purpose === 'maskable')) { console.error('site.webmanifest: no maskable icon'); failed = true; }
  for (const asset of [...icons, ...(mf.screenshots || [])]) {
    if (!asset.src || !fs.existsSync(path.join(DIR, 'public', asset.src))) {
      console.error('site.webmanifest: asset missing on disk ' + asset.src); failed = true;
    }
  }
} catch (e) {
  console.error('site.webmanifest INVALID: ' + e.message); failed = true;
}

// Digital Asset Links: OPTIONAL until the owner builds the signed
// Android app (docs/STORE-LISTING.md). The template carries explicit
// REPLACE_WITH_ placeholders and is deliberately held out of pushes,
// so a missing file must never fail the build. If the file IS present
// (template or real), it must parse and keep the standard TWA shape.
const assetlinksPath = path.join(DIR, 'public/.well-known/assetlinks.json');
if (!fs.existsSync(assetlinksPath)) {
  console.log('assetlinks.json optional: not present, skipping (add it with the real Android package + signing fingerprint)');
} else {
  try {
    const al = JSON.parse(fs.readFileSync(assetlinksPath, 'utf8'));
    const t = Array.isArray(al) && al[0] && al[0].target;
    if (!t || t.namespace !== 'android_app' || !t.package_name
        || !Array.isArray(t.sha256_cert_fingerprints) || !t.sha256_cert_fingerprints.length
        || !(al[0].relation || []).includes('delegate_permission/common.handle_all_urls')) {
      console.error('assetlinks.json: standard TWA shape missing'); failed = true;
    }
  } catch (e) {
    console.error('assetlinks.json INVALID: ' + e.message); failed = true;
  }
}

// package.json: ESM, build runs this verifier, test runs the suite, and
// the Postgres driver the Function needs at runtime is a dependency.
try {
  const pkg = JSON.parse(fs.readFileSync(path.join(DIR, 'package.json'), 'utf8'));
  if (pkg.type !== 'module') { console.error('package.json: "type" must be "module"'); failed = true; }
  if (!pkg.scripts || pkg.scripts.build !== 'node scripts/gen-png-assets.mjs && node scripts/verify.mjs') {
    console.error('package.json: scripts.build must generate PNG assets then verify'); failed = true;
  }
  if (!pkg.scripts || pkg.scripts.test !== 'node test.mjs') {
    console.error('package.json: scripts.test must be "node test.mjs"'); failed = true;
  }
  if (!pkg.dependencies || !pkg.dependencies.pg) {
    console.error('package.json: pg dependency missing - Function cannot reach Postgres'); failed = true;
  }
  if (!pkg.engines || !pkg.engines.node) {
    console.error('package.json: engines.node missing'); failed = true;
  }
} catch (e) {
  console.error('package.json INVALID: ' + e.message); failed = true;
}

function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.vercel' || e.name === '.git') continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}
const files = walk(DIR, []);

// No database file anywhere in the tree; JS syntax clean everywhere.
for (const f of files) {
  if (/\.sqlite(-wal|-shm)?$/.test(f)) {
    console.error('DATABASE FILE IN TREE: ' + path.relative(DIR, f)); failed = true;
  }
}
for (const f of files.filter((x) => /\.(mjs|js)$/.test(x))) {
  try { execFileSync(process.execPath, ['--check', f]); }
  catch { console.error('SYNTAX ERROR ' + path.relative(DIR, f)); failed = true; }
}

// Secret scan: assigned secret values / connection strings.
for (const f of files.filter((x) => /\.(mjs|js|json|html|md|sql)$/.test(x)
  && !x.endsWith('package-lock.json'))) {
  const text = fs.readFileSync(f, 'utf8');
  const rel = path.relative(DIR, f);
  if (/(ADMIN_PASSWORD|ADMIN_SETUP_TOKEN|BREVO_API_KEY|ADMIN_CODE)\s*=\s*['"][^'"]{8,}['"]/.test(text) && !f.endsWith('test.mjs')) {
    console.error('POSSIBLE SECRET (env assignment) in ' + rel); failed = true;
  }
  if (/postgres(ql)?:\/\/[^\s'"]+:[^\s'"]+@/.test(text)) {
    console.error('POSSIBLE SECRET (DB connection string) in ' + rel); failed = true;
  }
  if (/xkeysib-[A-Za-z0-9]/.test(text)) {
    console.error('POSSIBLE BREVO KEY in ' + rel); failed = true;
  }
}

if (failed) process.exit(1);
console.log('verify: OK (' + migrations.length + ' migration(s), no secrets found)');
