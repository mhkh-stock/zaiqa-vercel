# Zaiqa — backup prep (URGENT: Railway trial expiry ~19 Dec 2026)

The live app (Railway free trial from 2026-11-19) can be deleted with its
SQLite DB/uploads when the trial ends. **Take Backup A first** — it needs
no Railway dashboard. Nothing here touches live data; the parent/Hashir
runs these steps in the browser. Never paste secret values into chat,
screenshots, or repo files — env var NAMES only.

## Backup A — app data export (do first, ~2 minutes)
1. Sign in to the live site as owner:
   https://zaiqa-production.up.railway.app/
2. In the same browser open:
   https://zaiqa-production.up.railway.app/api/admin/export
3. Save the JSON privately (vendors, menus, hours, reviews, payments,
   order intents with customer contact details, user list; password/
   session secrets excluded by design).
4. Validate locally (no live contact):
   `node scripts/backup-validate.mjs <export.json> manifest.json`
   — checks tables/counts, confirms no secret fields, lists env names.
5. Prepare the Netlify import:
   `node scripts/import-export.mjs <export.json> import.sql`
   (run later on the Netlify preview DB branch first — see README).

## Backup B — Railway dashboard (parent browser steps)
1. railway.app → sign in → Zaiqa project → service.
2. **Variables tab:** note which NAMES exist (expected: `ADMIN_EMAIL`,
   `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, maybe `NODE_ENV`, `PUBLIC_URL`).
   Copy VALUES only into Hashir's password manager. Confirm
   `SEED_DEMO_DATA` / `LOCAL_DEV_CODES` are NOT set and
   `NODE_ENV=production` is set. If `ADMIN_PASSWORD` remains after
   bootstrap, note it for removal/rotation.
3. **Settings → Volumes:** is a persistent volume attached, and where?
   If none, the DB is container-ephemeral and Backup A is the only copy.
4. **Deployments tab:** note current deployment/commit + trial expiry/
   credit balance shown in the dashboard.
5. **Uploads:** the JSON export holds upload metadata only. If a volume/
   shell/file access exists, copy `uploads/` + `zaiqa.sqlite` privately;
   otherwise proof/gallery files must be re-uploaded after migration.
   With a DB file: `node scripts/export-sqlite.mjs zaiqa.sqlite export.json`
   (read-only, secrets excluded).

## Env var checklist for the new host (names only)
`ADMIN_EMAIL`, `ADMIN_PASSWORD` (first boot/rotation only),
`BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME` (optional),
`THROTTLE_SALT` (optional). Never `LOCAL_DEV_CODES` in production.
`NETLIFY_DB_URL` is set by Netlify.

## Restore path
Deploy zaiqa-netlify preview → set env vars → run import.sql on preview
DB → verify listings/hours/menus + SAMPLE labels → owner sign-in (env)
→ re-create managers (setup code by email) → production deploy →
cutover only on Hashir's word. Accounts return without passwords by
design. Keep the Railway original live until cutover is verified.
