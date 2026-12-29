# Zaiqa — Vercel + Neon package

Static frontend (`public/`) + Vercel Functions (`/api/*`, `/health`) +
Neon Postgres (`DATABASE_URL`, migrations in `db/migrations/`, applied
once with `node scripts/migrate.mjs`). Upload bytes are stored in
Postgres (`uploads_blob`); proofs/certificates are private and served
only to owner/uploader through the auth-checked function. Conversion of
the original Node/SQLite app with the 2026-12-11 phase-2 fixes included.
Original app/repo untouched — never push this package into it.

Routing note (verified live 2026-12-12): plain Vercel Functions route a
dynamic file segment to ONE path segment, so `api/[...path].mjs` alone
does NOT catch `/api/auth/login` (multi-segment paths returned Vercel's
plain-text 404). Nested entry files under `api/[...path]/` cover depths
2-5, all re-exporting `lib/adapter.mjs`; the handler routes on the URL. Entry files total 11 —
Vercel Hobby caps deployments at 12 functions (14 = failed build), so
saved/uploads/menu-item use shallower shapes (`POST /api/saved`
`{vendor_id}`, `GET /api/uploads?key=...`, menu item id in body).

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

## Environment variables (names only — Hashir sets values in Vercel)
| Name | Notes |
|---|---|
| `DATABASE_URL` | Neon pooled Postgres URL. Unset/unmigrated = DB endpoints return honest 503; `/health` reports `db_configured`. |
| `ADMIN_EMAIL` | Owner email. With `ADMIN_PASSWORD` creates owner at first sign-in. |
| `ADMIN_PASSWORD` | 12+ chars. Unset/short = no owner sign-in (fail-closed). `ADMIN_FORCE_PASSWORD_RESET=1` + new value rotates once. |
| `ADMIN_NAME` | Optional owner display name. |
| `BREVO_API_KEY` | Brevo HTTPS API key for OTP/setup emails. |
| `BREVO_SENDER_EMAIL` | Verified Brevo sender. Without both, registration/login-OTP pause with honest 503. |
| `BREVO_SENDER_NAME` | Optional. |
| `THROTTLE_SALT` | Optional extra salt for IP hashing. |
| `LOCAL_DEV_CODES` | NEVER set in production (ignored there anyway). Local test only. |

## Local test
```
npm install
npm test        # handler flows + migration/Postgres store on pg-mem + scripts on synthetic fixture
npm run build   # verify files/syntax/no secrets (Vercel build command)
```

## Deploy / setup checklist
1. `npm test` + `npm run build` green.
2. Vercel project connected to THIS repo (mhkh-stock/zaiqa-vercel); build command
   `npm run build`, output `public` (framework preset: Other).
3. Create Neon database, set `DATABASE_URL` in Vercel, then run the
   migration once against it: `DATABASE_URL=... node scripts/migrate.mjs`
   (seeds plans + 2 SAMPLE vendors; no accounts). Until this is done the
   site shell loads but listings/accounts return 503 — by design, and
   `/health` shows `db_configured:false` if the variable is missing.
4. Hashir sets `ADMIN_EMAIL`/`ADMIN_PASSWORD` and Brevo vars in Vercel.
   Safe to deploy before this: admin/OTP fail closed.
5. Verify live: `/health` flags, homepage + SAMPLE labels, dish search,
   vendor page hours/open-now, register (OTP email arrives) or honest
   503 without Brevo, owner sign-in + OTP, manager setup, payment submit
   → approve → approve again = 409, order intent totals + WhatsApp link, SAMPLE order blocked, mobile layout.
6. Cutover only on Hashir's word, after data import is verified.
   Rollback = redeploy the previous Vercel deployment; migrations are
   forward-only.

## Data migration + cutover checklist
1. **Backup first (urgent, BACKUP.md):** owner JSON export from the live
   Railway app + Railway dashboard env-name/volume check.
2. Validate: `node scripts/backup-validate.mjs <export.json> manifest.json`.
3. Import SQL: `node scripts/import-export.mjs <export.json> import.sql`,
   run against Neon, verify, then production.
   (Or from a DB file: `node scripts/export-sqlite.mjs zaiqa.sqlite export.json`.)
- Export first, import, verify counts/listings, only then production
  import + Hashir's cutover decision. Original stays live until then.
  Accounts import without passwords (owner from env, managers
  re-created, customers re-register).
- Uploads: export JSON holds metadata only. Proof/gallery files must be
  copied separately (re-upload via admin/manager UI) — plan this before
  cutover; private proofs from the old host stay private.

## Limits / what breaks
- Railway original must be backed up BEFORE ~19 Dec 2026 trial expiry
  (see BACKUP.md) whether or not Vercel cutover happens.
- pg-mem tests ≠ real Postgres/Vercel: DB provisioning, Brevo delivery
  and function routing are proven only by live checks.
- Password reset by emailed link (hashed token, 30-min expiry, attempts
  capped, sessions revoked) — needs Brevo configured, honest 503 until
  then. No SMS/WhatsApp API sending; no online payment gateway.
- Branded assets ship in-repo as text SVG: `public/bg.svg`,
  `public/favicon.svg`, `public/icon.svg`, `placeholder.svg`
  (no asset 404s, no binary uploads).

## Updates

This app checks for updates automatically: `public/update.js` compares its
`APP_VERSION` against `public/version.json` on load and every 30 minutes,
and shows an "Update now" banner when a newer version is live. A small
version chip in the bottom-right corner also lets users check manually.

On every push, bump the version in all three places so they stay in sync:

1. `public/version.json` — `version` (and `buildDate` / `notes`)
2. `public/update.js` — `APP_VERSION`
3. `package.json` — `version`

Pushing to GitHub (`main`) auto-deploys on Vercel; once the deploy is live,
users on the old version get the update banner and can update in one tap.

## v1.2.0 (2026-12-29) flow fixes
Halal status badge on every card/detail (verified / restaurant-declared /
not verified); vendor hero falls back to a labelled panel instead of a
blank map when no real address; header/bottom-nav/version-chip no longer
cover content; cart panel has quantity + remove controls; SAMPLE and
dine-in copy no longer instructs COD delivery; home stats exclude SAMPLE
from approved counts; empty activity chart replaced with an honest empty
state; registration is email-first with phone disabled and the OTP verify
panel staged until a code is sent; review form is sign-in gated; search
shows a result count, scrolls to results and can clear filters; city
choice persists and the city list comes from actual listings; vendor
photos fall back to a clear placeholder (no duplicate stock photos);
account button uses a person icon; Manager tab hidden for customers
(footer link kept); `#/staff` route explains staff sign-in. SAMPLE seed
is deterministic (Chapli Kabab House + Burns Road Nihari only).

## v1.2.3 (2026-12-29) top-level SEO
Full head metadata (title/description/robots/canonical/Open Graph/
Twitter card/theme-color/manifest), `robots.txt` (API disallowed) +
`sitemap.xml` (canonical home only — hash routes are not separate
crawlable URLs), branded `og-image.svg`, JSON-LD WebSite +
Organization (no LocalBusiness/rating/review schema: Zaiqa is a
directory, SAMPLE listings are not real businesses, and no ratings
are faked), noscript semantic summary, per-route dynamic document
titles, image alt text + lazy loading, Unsplash preconnect. Real
per-vendor SEO pages would need non-hash URLs/SSR — future step.

## v1.2.2 (2026-12-29) update-check fix
Version fetch gets an 8s AbortController timeout + one retry and
"Could not check — tap to retry" feedback; chip disabled while a
manual check runs. No more hung "Checking…" with no prompt.

## v1.2.1 (2026-12-29) real-user test fixes
Version chip moved into the footer flow so it never overlays content;
bottom-nav scroll clearance (`scroll-padding-bottom` + end padding);
contact form explicitly clears after success and disables Send while
sending (duplicate guard); manager/admin sign-in pages explain
setup/access codes like the staff page; vendor hero fallback reduced
(220px -> 140px); city menu notes more cities appear as real vendors
join (list stays data-driven from actual listings). Registration still
pauses honestly until `BREVO_API_KEY` + `BREVO_SENDER_EMAIL` are set.

## v1.2.4 (2026-12-29) missing features + assets
Password-reset email flow (`#/forgot-password` → Brevo link →
`#/reset-password`, hashed token, 30-minute expiry, 5-attempt cap,
sessions revoked, generic anti-enumeration reply, honest 503 when email
unconfigured); branded SVG assets — `favicon.svg`, `bg.svg` hero
background, `icon.svg` PWA icon, `placeholder.svg` picture fallback
(text-only so they ship through the UTF-8 push path).

## v1.3.0 (2026-12-29) real-app update system
Like hasho/MHSI: backend-connected `GET /api/version` (also
`/api/update`) returns version/build/notes from server code/env
(`APP_VERSION`/`APP_BUILD`/`APP_RELEASE_NOTES` overrides), never
cached. Visible header **Update** button (+ footer version chip)
checks on load, every 30 minutes, on tab refocus and manually;
banner + badge when a newer version is live. Pressing Update runs
the service-worker update (`public/sw.js`: cache-first shell,
network-first API, waiting worker), clears caches, shows an
"Updating… small restart" state and reloads preserving the hash
route and the cart (now persisted in `localStorage`); after the
restart a toast confirms "Updated to vX". Browsers without service
workers get an honest cache-clear restart fallback.

## v1.3.1 (2026-12-29) pro polish
Clean real-app UI: dev/extra details hidden from users (no Portal Admin/Vercel API/config wording, no home stats/activity clutter, single header Update control, no footer version chip, staff hidden from footer), sample honesty kept once and clearly, broken review-photo field removed, reset code hidden when the email link carries it, plain-English privacy/about/errors. All functions kept.
