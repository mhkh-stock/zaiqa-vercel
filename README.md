# Zaiqa — Netlify conversion package

Static frontend (`public/`) + Netlify Functions (`/api/*`, `/health`) +
Netlify Database Postgres (`@netlify/database`, migrations in
`netlify/database/migrations/`) + Netlify Blobs for uploads (private by
default; proofs/certificates served only to owner/uploader through the
auth-checked function). Conversion of the original Node/SQLite app with
the 2026-12-11 phase-2 fixes included. Original app/repo untouched.

## What it does
- Directory: browse/search (incl. dish search), city/category/open-now
  filters, vendor detail with menu, hours (overnight ranges work, PKT),
  reviews, saved vendors, listing reports, contact/newsletter (stored;
  no automatic reply/weekly promise).
- WhatsApp ordering with server-recorded order intents.
- Vendor admin: manager listings (pending approval), menu, hours,
  gallery (admin-approved), staff, sensitive-field update requests,
  subscription payments (manual reference/proof, idempotent approval).
- Owner admin: vendor approve/suspend/mark-real/verify-halal, manager
  creation (setup code by email), payment decisions, plans, reviews,
  users suspend (sessions revoked), notifications, JSON export.
- Auth: email + password + OTP by Brevo HTTPS. No seeded accounts.
  SAMPLE vendors are labelled, phone-less, halal-unverified, ordering off.
- Payments are manual only (COD / JazzCash / Easypaisa / Bank labels with
  admin verification). No gateway is claimed.

## Environment variables (names only — Hashir sets values in Netlify)
| Name | Notes |
|---|---|
| `ADMIN_EMAIL` | Owner email. With `ADMIN_PASSWORD` creates owner at first sign-in. |
| `ADMIN_PASSWORD` | 12+ chars. Unset/short = no owner sign-in (fail-closed). Remove after bootstrap if preferred; `ADMIN_FORCE_PASSWORD_RESET=1` + new value rotates once. |
| `BREVO_API_KEY` | Brevo HTTPS API key for OTP/setup emails. |
| `BREVO_SENDER_EMAIL` | Verified Brevo sender. Without both, registration/login-OTP pause with honest 503. |
| `BREVO_SENDER_NAME` | Optional. |
| `THROTTLE_SALT` | Optional extra salt for IP hashing. |
| `LOCAL_DEV_CODES` | NEVER set in production (ignored there anyway). Local test only. |
| `NETLIFY_DB_URL` | Set by Netlify automatically. Do not set manually. |

## Local test
```
npm install
npm test        # handler flows + migration/Postgres store on pg-mem + scripts on synthetic fixture
npm run build   # verify files/syntax/no secrets (Netlify build command)
```
## Deploy (parent/Hashir — credit discipline first)

Original stays live and untouched until Hashir decides cutover. Do NOT
push this folder into the original app repo (auto-deploy there can wipe
the live DB / restore old env). Deploy as a NEW Netlify site.

1. Record credit balance. `cd zaiqa-netlify` · `npm install` · `npm test` · `npm run build`.
2. Netlify CLI ≥26, `netlify login` (Hashir), then
   `netlify sites:create --name zaiqa` (or `netlify link`).
   Build settings if asked: command `npm run build`, publish `public`,
   functions `netlify/functions`, Node 22 (also in netlify.toml).
   If the site is ever connected to Git, turn OFF automatic production
   deploys (Site settings → Build & deploy → Continuous deployment).
3. Hashir sets env vars (names below) in Netlify dashboard → Site
   configuration → Environment variables. Values never in chat/code.
   Safe to deploy before this: admin/OTP fail closed, public site works.
4. Preview deploy (free): `netlify deploy --build` — provisions a preview
   DB branch + applies migrations. Test the draft URL (checklist below).
5. ONE production deploy (15 credits): `netlify deploy --build --prod`.
   Re-run checks, record credit balance after.
6. Cutover only on Hashir's word, after data import is verified on the
   preview branch (see migration checklist). Rollback = republish the
   previous deploy in the dashboard; migrations are forward-only.

Preview checklist: homepage + SAMPLE labels, search a dish, vendor page
hours/open-now, register (OTP email arrives) or honest 503 without Brevo,
owner sign-in + OTP, manager setup, payment submit → approve → approve
again = 409, order intent totals + WhatsApp link, SAMPLE order blocked,
`/health` flags, mobile layout.

## Data migration + cutover checklist
1. **Backup first (urgent, BACKUP.md):** owner JSON export from the live
   Railway app + Railway dashboard env-name/volume check.
2. Validate: `node scripts/backup-validate.mjs <export.json> manifest.json`.
3. Import SQL: `node scripts/import-export.mjs <export.json> import.sql`,
   run on the Netlify preview DB branch, verify, then production.
   (Or from a DB file: `node scripts/export-sqlite.mjs zaiqa.sqlite export.json`.)
- Export first, import on preview branch, verify counts/listings, only
  then production import + Hashir's cutover decision. Original stays
  live until then. Accounts import without passwords (owner from env,
  managers re-created, customers re-register).
- Uploads: export JSON holds metadata only. Proof/gallery files must be
  copied separately into Blobs (re-upload via admin/manager UI) — plan
  this before cutover; private proofs from the old host stay private.

## Credit estimate (shared Free plan: 300 credits/month, all sites)

Rates: production deploy 15 credits · previews free · bandwidth 20/GB ·
requests 2/10k. Estimates, to be measured on the first preview/prod deploy:

| Scenario | Deploys | Bandwidth | Requests | Est. total |
|---|---:|---:|---:|---:|
| Quiet (few visitors, 1 prod deploy/mo) | 15 | ~0.2 GB = 4 | ~20k = 4 | **~23/mo** |
| Busy (daily orders/listings, 2 prod deploys/mo) | 30 | ~2 GB = 40 | ~200k = 40 | **~110/mo** |

Images served through Functions count as bandwidth + requests — keep
gallery/product images small. If credits run out, ALL team sites pause
until the next cycle (no bill). Batch deploys; preview first (free).

## Limits / what breaks
- Railway original must be backed up BEFORE ~19 Dec 2026 trial expiry
  (see BACKUP.md) whether or not Netlify cutover happens.
- pg-mem tests ≠ real Postgres/Netlify: DB provisioning, Blobs, Brevo
  delivery, function routing and credit burn are proven only by the
  preview deploy. Preview DB branch is forked from production — treat
  preview data as real.
- No password-reset email flow beyond admin re-creation; no SMS/WhatsApp
  API sending (WhatsApp is a deep link); no online payment gateway.
