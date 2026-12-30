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
| `ADMIN_PASSWORD` | Optional fallback before setup (12+ chars). After one-time setup the DB hash wins and env password stops working. |
| `ADMIN_SETUP_TOKEN` | Generated 32+ char one-time token. Open `/#/admin-setup`, enter token + chosen admin password, 8-128 chars (password fields); setup then permanently disables. Remove token env after setup. |
| `ADMIN_NAME` | Optional owner display name. |
| `BREVO_API_KEY` | Brevo HTTPS API key for OTP/setup emails. |
| `BREVO_SENDER_EMAIL` | Verified Brevo sender. Without both, registration/login-OTP pause with honest 503. |
| `BREVO_SENDER_NAME` | Optional. |
| `THROTTLE_SALT` | Optional extra salt for IP hashing. |
| `LOCAL_DEV_CODES` | NEVER set in production (ignored there anyway). Local test only. |
| `PG_POOL_MAX` | Optional. Per-instance DB pool size, default 2, clamped 1-5. Leave unset on free tier. |

## Local test
```
npm install
npm test        # handler flows + migration/Postgres store on pg-mem + scripts on synthetic fixture
npm run build   # verify files/syntax/no secrets (Vercel build command)
node scripts/load-test.mjs   # synthetic pg-mem load test, never touches production
```

## Deploy / setup checklist
1. `npm test` + `npm run build` green.
2. Vercel project connected to THIS repo (mhkh-stock/zaiqa-vercel); build command
   `npm run build`, output `public` (framework preset: Other).
3. Create Neon database, set `DATABASE_URL` in Vercel, then run the
   migration once against it: `DATABASE_URL=... node scripts/migrate.mjs`
   (seeds plans + 2 SAMPLE vendors; no accounts). Until this is done the
   site shell loads but listings/accounts return 503 — by design, and
   public `/health` stays minimal (operator flags are owner-session only).
4. Set `ADMIN_EMAIL` + generated `ADMIN_SETUP_TOKEN` in Vercel, redeploy, open `/#/admin-setup` and set the admin password there; then delete the token env and redeploy. Brevo vars enable email OTP/reset.
   Safe to deploy before this: admin/OTP fail closed.
5. Verify live: `/health` ok, homepage + SAMPLE labels, dish search,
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

On every push, bump the version in all five places so they stay in sync
(tests enforce this):

1. `public/version.json` — `version` (and `buildDate` / `notes`)
2. `public/update.js` — `APP_VERSION`
3. `package.json` — `version`
4. `lib/core.mjs` — `VERSION` (backend `/api/version`)
5. `public/sw.js` — `VERSION` (service-worker cache name)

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

## v1.4.0 (2026-12-29) store-ready PWA
Full manifest (id/lang/dir/categories/shortcuts, 192/512/maskable SVG
icons, labelled illustrative SVG screenshots, related-applications
false), standalone legal pages for store links (`/privacy.html`,
`/terms.html`, `/delete-account.html`, dated 2026-12-29, operator
details as explicit `[OWNER TO FILL]` placeholders — nothing
invented) with matching in-app `#/privacy` / `#/terms`, and real
in-app account deletion (`POST /api/auth/delete-account`, Profile UI,
password + typed DELETE; customer/staff data deleted/anonymised,
sessions revoked, manager/owner refused with the honest route; order
intents are unlinked and documented as not auto-deleted). Filled
Google Play data-safety + Apple App Privacy tables, age-rating notes
and a no-permissions audit live in `docs/STORE-READINESS.md`, with the
owner's remaining blockers (developer accounts/fees, signing keys,
PNG icons/screenshots, custom domain, real restaurant data, privacy
contact, Brevo/admin env). SAMPLE honesty kept.

## v1.4.0 (2026-12-29) store readiness + attraction photos + small-bug sweep
Store readiness: full Privacy/Terms/Delete-account pages (standalone
URLs + in-app), in-app account deletion for customers/staff (manager/
owner refused honestly with the transfer route), richer PWA manifest
(192/512/maskable icons, labelled illustrative screenshots, shortcuts).
Attraction frontend: decent real food photo on the front hero
(Unsplash, captioned "Illustrative food photo"), sample cards show a
generic category food photo with a clear "Sample photo" ribbon (never
claimed as the sample restaurant's own), dish photos on menu items,
gallery upload (file or URL) in the manager dashboard with captions,
admin gallery photo previews, safe image URLs + lazy loading + alt
text + dimensions everywhere.
Small-bug sweep (frontend/backend/DB/flow): home no longer fetches
every vendor's detail (price/matched dishes from the list API); cart
clears after a recorded order with a WhatsApp fallback link; stale
CSRF token cleared on logout/session loss; "✓ undefined" success
messages fixed; no `window.prompt`; plans page no longer invents
fallback prices; city/category/login inline-handler quoting fixed for
apostrophes; async page errors paint instead of stuck "Loading…".
Backend: invalid clock times (25:99) rejected, duplicate order lines
merged + bulk cap, null order items 400 not 500, reports must target
a public vendor and its own menu item, saved only for public vendors,
review comment/delivery validation, one flag per review pile-on
guard, contact 10+ chars, newsletter unsubscribe, password length
cap, code-verify throttling, signed-in CSRF for contact/report/order,
upload role + strict base64 + proof/certificate kind checks, gallery
must reference a public upload, hours must cover 7 distinct days,
vendor city/menu name cannot be blanked, admin reject/suspend needs
a reason, mark-real blocked while the name still says SAMPLE,
update-request approval whitelists sensitive fields, notifications
queried per-user (no 200-row window miss), expired sessions cleaned.
DB: index migration for notifications/orders/payments/uploads/saved/
reports/etc.; schema DDL now runs idempotently on every cold start so
partial schemas heal and new indexes reach existing databases;
seed dishes guarded against duplication; `scripts/migrate.mjs` is
tracked + re-runnable with baselining. 171 tests.

## v1.4.1 (2026-12-29) code-ready for stores
Legal placeholders filled with real operator details (Muhammad
Hashir, Pakistan, support mhkh3200@gmail.com — no postal address
invented): Pakistan governing law, refund rules (unapproved/duplicate
manager-plan payments refunded, live-plan period non-refundable,
pro-rata if Zaiqa ends a listing without breach; food refunds from
the restaurant), and retention periods (orders/contact/reports 12
months, payment proofs/certificates 2 years, audit 24 months,
backups rotate within 30 days) across `/privacy.html`, `/terms.html`,
`/delete-account.html` and in-app `#/privacy` / `#/terms`. Manager
self-delete is now real: `POST /api/auth/delete-account` (password +
typed DELETE, Profile UI) unassigns the manager's listings to the
owner and takes them offline (never deleted, never left public,
staff access removed, owner notified), deletes payments/
certificates/uploads with the account; only the env-controlled owner
is refused. `public/.well-known/assetlinks.json` ships as an explicit
`REPLACE_WITH_…` template (package + SHA-256 fingerprint are the
owner's signing step; placeholder can never verify) and is excluded
from the SPA rewrite. Screenshot SVGs stay honestly labelled
illustrative/sample. `docs/STORE-LISTING.md` holds copy-ready Play/
Apple title, short/full description, data-safety summary, graphics
and assetlinks instructions. 238 tests. Not pushed/deployed by this
change.

## v1.4.3 (2026-12-29) build fix — assetlinks optional
`scripts/verify.mjs` referenced an undefined `al`, so every build
failed with `assetlinks.json INVALID: al is not defined` (the v1.4.1/
v1.4.2 Vercel deploy error). Asset links are now optional: a missing
`public/.well-known/assetlinks.json` logs a note and passes (the
`REPLACE_WITH_…` template is held out of pushes until the signed
Android app exists); a present file is parsed and must keep the
standard TWA shape. The test suite treats it the same way. Includes
the v1.4.2 navigation/header/dashboard-tab fixes. Not pushed/deployed
by this change.

## v1.4.4 (2026-12-29) authentic role workflows
- Order status flow: sent_to_whatsapp -> confirmed -> preparing ->
  on_the_way -> delivered (or cancelled early), updated by the owning
  manager or assigned staff only, audited, customer notified. Customers
  see status in My orders; guests track at #/track with reference +
  phone + tracking code (hashed at rest, shown once at order time).
- Reviews are authentic: customer-only, one per DELIVERED order of
  theirs at that restaurant, marked Verified order. Optional food
  photo (customer upload kind=review) stays hidden until admin
  approves it in Reviews moderation.
- Staff limits enforced server-side: order status + dish availability
  + open/close for the assigned restaurant only. No details/hours/
  gallery/menu create-delete/payments/certificates/staff creation.
  Manager payments/certificates/staff require owning the vendor.
- Plans: admin create (draft or published, with description), edit
  days/price/description, publish/unpublish (deactivate). Manager
  payment snapshots plan days + amount + note; admin verify starts
  plan with subscription_started_at + expiry; reject needs a reason.
  Public = approved AND active plan (sample exempt, ordering off).
- Admin UI state-aware: approved vendors show Suspend only, pending
  show Approve/Reject, suspended show Unsuspend; plan/public state
  shown; empty Payments/Approvals/Orders/Reviews explain what will
  appear and what to do. Accounts search; suspend = deactivate;
  delete needs typed DELETE + reason (audit), sessions revoked,
  listings unassigned + offline (never deleted).
- Migration 20261229210000_role_workflows.sql (ALTERs before indexes);
  schema-sql regenerated. Tests 293.

## v1.4.5 (2026-12-29) admin Assign plan fix (local, not pushed)
- Admin Vendors now has a working **Assign plan** button for real
  restaurants: choose a published plan + required reason (payment
  verified outside Payments, or complimentary), audited as
  `vendor_assign-plan`, sets/extends subscription start + expiry and
  notifies the manager. Normal flow is unchanged: manager chooses/pays,
  admin verifies in Payments. Unpublished plans and SAMPLE listings
  cannot be assigned (409); a manager must be assigned first.
- SAMPLE rows now read "SAMPLE — no plan needed / Public exception ·
  ordering off" instead of "No plan / Public"; a real approved
  restaurant with no active plan reads "Not public — needs active plan".

## v1.4.6 (2026-12-29) cart page + Track order nav (local, not pushed)
- `#/cart` is now a real page (was "Page not found"): empty state with
  Browse/Track links, or the saved cart's restaurant, item lines with
  quantity/remove, totals + delivery fee, honest block reasons
  (sample/closed/no-delivery/minimum), and the same WhatsApp checkout
  form/order flow as the restaurant page. Stale carts (restaurant or
  dishes gone) explain themselves with a Clear cart action.
- Visible **Cart** (with item count) and **Track order** links in the
  desktop header nav, mobile bottom nav and footer for public/customer
  users (hidden for manager/staff/admin), with active-state highlighting.
- Tests 305 passed, build verify OK.

## v1.4.7 (2026-12-29) pro account/settings + hide owner UI (local, not pushed)
- Public/header/bottom nav/footer: guests see simple **Login/Register**
  only; no Admin/Manager/Staff/Plans dashboard links anywhere public.
  After login the matching dashboard link appears **inside Profile**
  only (Admin for owner, Restaurant for manager, Staff for staff);
  customers see Saved/Track instead.
- Profile shows own account (name/email/phone/role). Settings:
  edit name, add/change/remove contact number (PK `03xxxxxxxxx` or
  international `+...`, validated + duplicate-checked, saved in DB),
  Theme **Dark/Light/System** (persisted device + DB, System follows
  `prefers-color-scheme`, dark styles app-wide), **Location On/Off**
  (chosen-city filter only when on; off = All Pakistan; never GPS),
  **Notifications On/Off** (off stops new in-app notifications),
  **Language English/اردو** (main menus + RTL; restaurant content stays
  as listed), change password (current required, other sessions
  revoked, this device stays signed in), Privacy/Terms, delete
  account, and **Log out at the very end**.
- Backend: `PATCH /api/auth/profile` extended + `publicUser` settings;
  migration `20261229213000_account_settings.sql` (ALTERs), schema-sql
  regenerated.

## v1.4.8 (2026-12-29) easy secret role entry (local, not pushed)
- Register is one simple choice: **Order food** (customer) or
  **I own a restaurant** (manager). Restaurant owners self-register
  with name/email/password + emailed code, exactly like customers
  (`MANAGER_SELF_REGISTER=true`); no asking the team to create an
  account. Staff still cannot self-register — manager/admin invites
  them, they activate with the emailed setup code.
- One simple **Login** for everyone; after login (and after register
  verification) every role lands in **Profile**, where only their own
  dashboard link shows (Admin for owner, Restaurant for manager,
  Staff for staff, Saved/Track for customer). No public admin
  register/option; the owner email can never self-register (409) and
  only signs in. `publicUser` carries `home`/`dashboard` routing only
  inside the signed-in session response.
- Manager Profile shows an onboarding checklist (EN + Urdu) from
  `GET /api/manager/onboarding`: 1 Add restaurant, 2 Choose plan,
  3 Pay admin, 4 Admin approval, 5 Restaurant public — with
  done/current/waiting status and hints. A manager cannot approve
  their own restaurant or plan; public still needs admin approval
  AND an active plan.

## v1.4.9 (2026-12-29) public pricing + contrast + search (local, not pushed)
- Admin dashboard + dialogs: card background always paired with ink
  text in Light and Dark (no white-on-white headings).
- **Plans & pricing is public** (`#/offers`): live published plan
  prices/descriptions for anyone, linked from Home, desktop nav,
  footer and Register (manager choice). Buying still needs a
  restaurant account; admin approval + active plan still gate public.
- Search relevance: name/dish matches outrank category/city, which
  outrank description mentions; when a strong match exists weak
  description-only matches are dropped ("Nihari" returns Nihari, not
  Chapli). API returns `count`/`query`; home shows `N results for "…"`.
- Test-named vendors (`test/testing/demo/dummy`, non-sample) are
  hidden from public list/detail; SAMPLE listings stay labelled.

## v1.4.10 (2026-12-29) written-options order audit (local, not pushed)
- Footer: Delete account is now the last link (after Login/Register/
  Profile), not before them. Header/bottom nav order unchanged
  (Home, Saved, Cart, Track order, Plans on desktop, Login/Register
  or Profile).
- Profile: My orders and Notifications come before Settings;
  Change password, Privacy & terms, Delete my account, then
  Log out truly last.
- Login explains the emailed code before the form; Register shows
  the paused/code note before the fields and the Verify panel
  directly after registering (Staff panel last).
- Restaurant page: Call before Contact Zaiqa, Share before Report,
  review ratings Overall/Food/Hygiene/Value/Delivery. Checkout:
  payment method before optional instructions; Clear cart last.
- Manager tabs grouped Menu/Gallery, details/hours, payments/
  requests/certificates, reviews/reports, Staff last. Admin tabs:
  Vendors/Approvals, Plans/Payments, Orders, Reports/Reviews/
  Messages, Accounts, Audit log last; vendor Approve/Reject first
  in row actions, Users before Clean old test accounts, Audit log
  before Backup export.

## v1.4.11 (2026-12-29) Mark-as-real fix + test cleanup guidance (local, not pushed)
- Root cause: seeded SAMPLE listings have no manager, no phone and a
  SAMPLE name, but Mark as real only asked for a verification reason and
  then 409'd on those missing fields — there was no UI path to supply
  them, so Sample status silently never changed.
- Fix: one guided modal (real name, manager account ID, real
  delivery/WhatsApp phone, verification reason) -> backend validates
  active manager + PK phone + non-SAMPLE/TEST name, flips `is_demo`
  off, updates name/slug/phone/manager, de-samples menu dish names,
  audits the reason, and returns `is_sample:false` + next step
  (assign/verify an active plan before it goes public). Failures show
  "Not marked real: <exact reason>".
- Admin vendor list now carries explicit `is_demo`.
- Test-residue cleanup guidance in Admin -> Accounts: suspend TEST
  vendors, unpublish TEST plans, check TEST orders/reviews, delete old
  test accounts, confirm in Audit log.

## v1.4.13 (2026-12-29) Google verification
Google Search Console verification meta added to the homepage head so Zaiqa can be verified and appear in Google search.

## v1.4.12 (2026-12-29) grand deep-test fixes (local, not pushed)
- Uploaded dish/restaurant photos (`/api/uploads?key=...`) were stored
  but stripped from the public vendor/menu API, so they never showed;
  `publicImgUrl` now passes our upload route (and http(s)) through for
  primary/banner/menu/gallery/review images, and manager create /
  sensitive-update accept an owned upload URL for image fields.
- Sensitive update requests can no longer blank the restaurant name or
  delivery phone (refused at request and at admin approval, so old
  pending requests cannot un-name/un-phone a live listing); image/maps
  links may still be cleared.
- Invalid delivery fee / min order on vendor create is a 400 instead
  of silently storing 0.
- Settings/vendor/menu/plan booleans are strict: the string "false"
  is a 400 instead of saving as true.
- Mutations require `Content-Type: application/json` (415 otherwise),
  so cross-site simple form posts cannot reach guest order/contact or
  auth endpoints; `/health` is GET-only.
- Test suite: the v1.3.4 static block sat after `process.exit` and
  never ran — moved before the summary; v1.4.12 regression tests added.

## v1.4.14 (2026-12-29) Direct WhatsApp + centred map
- Menu shows a visible Direct WhatsApp order button (and per-dish WhatsApp order); sample/closed/no-delivery states are honestly disabled.
- Restaurant page opens with Google Map centred on the restaurant; sample listings show city area only, labelled not a real location.

## v1.4.20 (2026-12-30) Round-2 P2 audit fixes + offline requirements
- Offline by role: a new/guest user offline sees the saved home,
  restaurants, menus, plans, download/help, searches the saved copy
  and keeps a local cart draft; login/register/payment need internet
  and an order can only be saved as a queued draft. A permanent
  signed-in customer offline sees their saved profile, saved places,
  cart and last orders/track snapshot, can edit the cart and queue an
  order intent that syncs on reconnect (never shown as placed before
  the server records it). Manager/staff/admin offline see their own
  dashboard snapshot; menu/detail/hours edits queue as drafts, while
  approvals, payments and order-status changes are blocked offline.
  Everything saved shows a last-updated stamp and a stale warning;
  snapshots clear on logout/account deletion. The service worker
  caches only public API copies, never private account/dashboard data.
- Manager orders/reports/update-requests are queried per vendor (with
  `vendor_id`/`limit`/`before_id` pagination on orders) instead of
  "latest 200 platform-wide then filter", which at scale pushed a
  manager's own orders out of the window.
- Upload orphans: blob rolled back if the metadata insert fails;
  unattached own uploads older than 7 days are pruned on new upload;
  `DELETE /api/uploads` removes an unattached file (409 while still
  referenced); deleting a dish or replacing its photo cleans the old
  upload when nothing else references it.
- Cache: every API JSON response is `Cache-Control: no-store` (+ Vary
  Cookie/Authorization), and Vercel headers set no-store on `/api/*`,
  `/health` and `/version.json` — auth/manager/admin payloads with
  personal data are never shared-cacheable.
- HEAD works on the API (GET headers, empty body, Content-Length),
  including `/health` and `/api/version`.
- Health leak closed: public `/health` returns only ok/app/ordering/
  email_codes_available; admin-setup/db/dev-code flags are owner-only.
- Newsletter double opt-in: subscribe/unsubscribe need the emailed
  48-hour token (hashed at rest, hash-fragment link) or the signed-in
  owner of the address — nobody can subscribe/unsubscribe someone
  else. Pending/unsubscribe flows have confirm pages in the app.
- Menu edit UI: managers edit dish name/price/category/description/
  availability in place (PATCH API already existed); no delete+re-add.
- Search: live-as-you-type on home (350ms debounce), clear × in the
  pill, and state in the URL (`#/?q=&city=&cat=&open=1&sort=`) so
  results are shareable and survive back/forward and update restarts.
- Soft-404 closed: the SPA catch-all rewrite is gone (hash routing
  needs no server fallback); unknown paths serve `public/404.html`
  with a real 404, unknown hash routes show a proper not-found page
  with noindex.
- OG/Twitter image is a real 1200x630 PNG (`og-image.png`, generated
  at build from base64 like the PWA icons) — SVG og:images do not
  render on WhatsApp/Facebook/Twitter.
- Privacy: OpenStreetMap disclosure + click-to-load map (no Google
  request until "Show map" is tapped); retention specifics for
  pending newsletter signups, unattached uploads, and periodic-review
  maximums, in both `/privacy.html` and the in-app policy.
- Migration `20261230120000_v1420_p2.sql` (newsletter token columns;
  per-vendor indexes for orders/reports/requests/uploads).

## v1.4.19 (2026-12-30) P1 fixes
- Plan clock pause: payment/assign-plan days for a not-yet-approved (or
  suspended/rejected) restaurant are banked in
  `vendors.subscription_pending_days` and start counting only on admin
  approval; a plan whose clock ran before first approval is shifted so
  the full paid duration is restored. Manager/admin/onboarding show
  banked days honestly.
- Staff: managers list their staff (incl. setup-pending) and revoke
  access (`GET/DELETE /api/manager/staff`); revoke signs the staff member
  out at once and suspends the account when no restaurant remains.
- Unverified accounts: login shows inline verify + resend; Register has
  a verify/resend entry and a setup-code resend. Invited manager/staff
  (`users.setup_pending`) must activate via the setup form — plain verify
  cannot session them or burn the setup code; resend has a 60s
  per-account cooldown and a generic response.
- Auto-update never eats forms: dirty fields/modal block the silent
  auto-apply (banner instead), and typed non-password fields are
  snapshotted before any restart and restored after.
- Cart: visiting/adding at another restaurant warns instead of silently
  clearing the cart; the old cart is kept until the user chooses.
- Orders: `client_request_id` idempotency (scoped hash, unique index) —
  double-tap/retry returns the recorded order, no second row. Status
  wording is honest everywhere (`sent_to_whatsapp` = recorded, waiting
  for the restaurant to confirm on WhatsApp; `status_label` in API/UI).
- Uploads: IP + per-account hourly throttle (30). Gallery/review photos
  are `pending` (owner+admin only) until approved; approval publishes,
  rejection re-privatises.
- Reviews: one flag no longer hides a review — 3 distinct signed-in
  reporters hide it pending admin check; own-review flags refused; admin
  restore clears flags. Null legacy ratings stay null (never fake 0).
- Certificates: approved certificates show as a public badge (type only,
  file stays private); admin/manager lists show vendor/manager, status,
  note and the private file link; rejection needs a reason.
- Null/array/scalar JSON bodies are a clean 400, never a 500.
- Migration `20261230110000_v1419_p1.sql` (idempotent DDL on cold start;
  setup_pending backfill only for pre-release unverified manager/staff).

## v1.4.18 (2026-12-30) Update/search/header fixes
- Stale cached app auto-applies a newer version once per tab session (route + cart preserved; typing or a failed restart falls back to a banner below the sticky header, never overlapping it).
- Search/clear/sort/city changes show a loading state at once and never leave stale results; empty results in a city suggest matching places in another city / all Pakistan. Clear search removes only text, Clear filters keeps the city, All Pakistan is its own action.
- Zaiqa wordmark in the header, Cart + Track links in the header, live header-height tracking for sticky offsets, red still closed dot, “No phone listed” is plain text not a link, map loading/failure states, signed-in notice on Login/Register, and high-contrast plan cards.

## v1.4.17 (2026-12-30) Live-bug fixes
- PNG PWA icons (192/512/maskable/apple-touch) + PNG screenshots in the manifest, generated at Vercel build time from base64 text in `scripts/gen-png-assets.mjs` because the GitHub push route is UTF-8 text only and cannot carry binary PNGs; SVG icons remain as fallback.
- SPA fallback no longer swallows missing static files: `/icon-192.png`-style misses and other file URLs return an honest 404 instead of the app shell; extensionless routes still load the app.
- Clear search / Clear filters preserve the chosen city. Single-result grid no longer stretches one card; vendor map name pill is width-capped with full name on hover/long-press title.
- Restaurant-not-found page is friendly with Browse / Own-a-restaurant actions and support email mhkh3200@gmail.com (also shown on Contact; no support WhatsApp number is invented).
- Toasts have a × dismiss button and dismiss on route change (except the toast explaining that navigation). Every password field gets Show/Hide plus inline length/match hints. Plan cards show approximate monthly and yearly totals.

## v1.4.16 (2026-12-29) Header/status/toast/reviews/categories
- Header overlap fixed: real sticky-header height (156px) drives scroll
  padding + dashboard sidebar offset; desktop nav compacts at
  901–1140px instead of squeezing into location/Update; Update label
  drops on small phones; city menu anchors under the location button.
- Closed dot/status: green pulsing dot only when open, red still dot
  when closed, grey "Hours not set" when no hours exist. API now sends
  the real next opening/closing (`opens_at`/`opens_in_days`/
  `closes_at`, overnight-aware) instead of reusing today's times.
- Share copies the link with a toast, not an alert. Save explains
  clearly when login (or a customer account) is needed, via toast.
- Reviews copy accurate: singular/plural, no "0 reviews" duplication,
  sample listings say reviews are off, empty state and guest copy state
  the delivered-order rule, long lists say "latest X of N".
- Categories: `/api/categories` returns public place counts (optional
  `?city=`); home hides empty categories and shows counts.

## v1.4.21 (2026-12-30) Market cleanup
Customers see restaurants first: Plans moved to “For restaurants”, offline panel only when offline/queued, home download/newsletter panels removed, hero/nav overlap fixed. Role dashboards remain inside Profile only. Dead newsletter/account/saved/uploads/menu-item routes added; offline snapshots strip private fields and expire in 24h; inline-handler quoting and login credential retention fixed.

## v1.4.22 (2026-12-30) Professional market interface
System + phone UI polish like professional food apps: high-contrast hero,
compact sticky header/search, clean cards/vendor/menu/profile/cart surfaces,
full-width phone bottom navigation with safe-area spacing so content, toasts
and cart bar are never covered, responsive 360/390/tablet/desktop layouts,
dark theme, focus and reduced-motion support. Internal/useless details stay
hidden from customers; role tools remain inside their own dashboards.

## v1.4.23 (2026-12-30) Calm professional theme
Softer writing colours and font weights (headings/buttons 600, body 400,
labels 500), compact subtle offline note instead of the large yellow-bordered
card, polished header/search/profile, WCAG contrast kept, system + phone.

## v1.4.24 (2026-12-30) Security: dashboards need live sign-in
Manager/staff/admin dashboards and details are never cached on the device
or restored from an offline/saved copy — they require a live server
session with the matching role, checked on every dashboard open. Legacy
privileged snapshots saved by older versions are purged on load. Only a
customer's own profile/saved/orders snapshot remains for offline use.
Session expiry (401) or logout wipes all private device data.

## v1.4.25 (2026-12-30) Single-position navigation
No duplicate buttons: header = logo/location/search + Cart, Orders and
one Login/Profile button (desktop also Home/Saved); phone bottom nav =
Home, Search, Cart, Orders, Profile/Login only; footer = About, Contact,
For restaurants, Download, Privacy, Terms, Delete account. Register lives
on the Login page; Saved lives in Profile on phone.

## v1.4.26 (2026-12-30) Admin-managed locations
Locations (cities) are stored in the DB `locations` table and managed in
Admin → Locations: add, edit/rename (restaurants update automatically),
publish/unpublish, reorder, delete (blocked while restaurants use it).
"All Pakistan" is built in. The front location selector and the manager
restaurant city dropdown read the live published list; managers can only
choose a published location. Professional pin-pill selector with counts
and selected state on system and phone. All changes are audit-logged.

## v1.4.27 (2026-12-30) Professional dashboard action sequence
Status is a quiet badge (never a button); primary actions first (Approve/Reject/Suspend, order next, Publish), secondary actions in a Manage menu (assign manager/staff, plan, verify halal, mark real, rename, delete). Consistent dash table/rows system+phone, calm weights.

## v1.4.28 (2026-12-30) GPS on tap
“Use my location” in the location selector, Profile settings, checkout
delivery pin and vendor route map. Browser geolocation permission is
requested only on tap; denied/unavailable/timeout fall back to manual
city/address with a clear message. Nearest published city is detected
from admin-managed city-centre latitude/longitude (Admin → Locations;
Peshawar/Karachi and other known centres backfilled). Restaurants can
add an optional public pin (manager details, or tap GPS at the
restaurant) for true distance sorting; without a pin, distance uses
the city centre and is labelled approximate. Exact customer GPS stays
in tab memory only — never localStorage or the Zaiqa server — unless
the customer keeps the GPS pin in a submitted delivery address, or
taps Show route (OpenStreetMap then receives the start point).

## v1.4.29–v1.4.30 (2026-12-30) Full-cover hero, words restored
The biryani photo now truly covers the whole hero (figure is a direct
child of the hero, not trapped inside the centred text column), with a
dark gradient overlay and the headline, subtitle and Browse restaurants
button clearly visible above it on system and phone.

## v1.4.52 (2026-12-31) Saved on phone + tracking privacy
- Phone bottom navigation is now Home / Saved / Cart / Orders /
  Profile. Saved places (favourite restaurants for quick reordering,
  with saved-place offers in notifications) was desktop-only before;
  Search keeps its one position in the always-visible header search
  box. Guests tapping Saved see its purpose + Login; team roles do
  not see Saved.
- Public order tracking asks only the order reference + private
  tracking code (no phone number) and replies status-only:
  reference, restaurant, status, updated time. Name, phone, address,
  items, total and payment are never shown publicly; full private
  details stay in signed-in Profile -> My orders, scoped to the
  owning customer. Legacy orders without a tracking-code hash cannot
  be tracked publicly.

## v1.4.51 (2026-12-31) Grouped menus — one specific button, options inside
- Header: signed-in Account button opens ONE account menu (role home,
  role tools in sequence, Profile & settings, About & help, Check for
  updates, Log out last). The standalone header Update button moves
  inside it (update-available dot shows on the Account button); guest
  tap still goes straight to Login, and a certificate-pending owner
  keeps only the pending-page bell. Theme icon stays before the bell
  and account; Cart, Orders, location, Search, For restaurants and
  Download stay visible (Download still hides once installed).
- Manage/More menus are now real menus everywhere (admin/manager rows,
  dish delete, order Cancel, staff Revoke, admin review moderation,
  vendor Share/Contact/Report, cart Clear cart, profile quick tools):
  primary action stays visible outside, secondary options inside one
  labelled button. aria-haspopup/expanded/controls, role=menu/menuitem,
  Esc + outside-tap close with focus return, arrow/Home/End keys, one
  menu open at a time, phone bottom sheet above the bottom nav, desktop
  dropdown that table overflow cannot clip, light/dark/System readable.
- Delete stays signed-in only in Profile's Danger zone, last, after
  Log out; no delete/logout duplicates were added to menus.

## v1.4.50 (2026-12-31) Public footer on Home only
- About / Contact / Privacy / Terms / Account deletion / newsletter /
  copyright render once, at the bottom of Home only. Inner pages
  (For restaurants, vendor, cart, orders, dashboards, legal, auth)
  end with their own specific content — no repeated bottom block.
- About keeps its specific help/legal content without duplicating
  the newsletter; signed-in delete stays in Profile's Danger zone,
  last, after Log out.

## v1.4.49 (2026-12-31) Each page its own content — no repeated bottom block
- The global footer is removed: About / Contact / Privacy / Terms /
  Account deletion / newsletter / copyright no longer repeat at the
  bottom of every page. Each page now ends with its own content only.
- Those links live in ONE place: the About page is the help & legal
  hub (Contact, Privacy, Terms, Account deletion explanation,
  newsletter subscribe/unsubscribe, copyright). Guests reach it from
  one "About & help" link on Login; signed-in users from Profile's
  Privacy & terms panel. Register shows the Terms/Privacy agreement
  line at signup. Standalone /privacy.html, /terms.html and
  /delete-account.html stay for app stores, cross-linked there and
  from the Privacy page; signed-in delete stays in Profile's Danger
  zone, last, after Log out.
- Duplicate download panel removed from Profile (Download lives in
  the PC header / phone home hero, one visible set per device, plus
  its own Download page; still hides once installed). A duplicated
  notifications bell block in the header (same IDs twice) is removed
  — one bell, before the account button, signed-in only.
- Kept as required navigation only: header (logo, location, search,
  theme, bell, account/login, cart/orders, For restaurants,
  Download) and phone bottom nav (Home/Search/Cart/Orders/
  Profile-Login), plus page-specific actions and back links.

## v1.4.48 (2026-12-31) One-login role routing hardened
- One Login for customer / manager / staff / admin; the server sends
  each account's own home (`#/account`, `#/manager`,
  `#/manager-pending`, `#/admin`) on register-verify, password login,
  login-code verify, setup activation and admin setup, and the
  client only honours a home that matches the signed-in role.
- Server-enforced role gates now distinguish guest (401
  `sign_in_required`) from signed-in wrong role (403 `wrong_role` +
  own home): opening another role's area no longer wipes the local
  session or bounces login <-> dashboard. Certificate-pending
  managers stay locked to the pending page (single-notification
  read now works there); an expired certificate re-locks the
  dashboard and renewal re-upload unlocks after admin approval.
- Codes are single-use even under concurrent submits (atomic claim),
  wrong attempts burn after 5, malformed codes do not count, login
  and reset resends have a 60-second cooldown that keeps the first
  code/link valid, and a resend after the cooldown invalidates the
  old code. Sessions rotate on sign-in/account switch, logout always
  works (even with a stale form token) and revokes server-side, and
  expired/suspended/unknown-role sessions are deleted so they can
  never resurrect. Private API/upload responses stay `no-store`;
  approved gallery/review photos use a short browser-private cache.

## v1.4.47 (2026-12-30) Notifications flow — bell, unread, exact item
- One bell in the header before the account button (signed-in only;
  a certificate-pending owner keeps only the pending-page bell).
  Unread count badge, dropdown list, mark-all-read, refresh on
  focus/return and every minute while open.
- Customer: order recorded + every status change, review posted,
  restaurant/Zaiqa reply to their comment, review photo/hide/restore,
  listing-report outcome, and saved-restaurant offers (new dish,
  price drop, saved place approved/listed). Manager: new order,
  review, report, payment/certificate/vendor decisions, plan offers.
  Staff: new order, added/removed. Admin: orders, reviews, reports,
  payments, certificates, registrations, contact messages.
- Every notification carries a deep link; tapping marks that one
  read and opens the exact order/review/dish/payment, highlighted.
  Restaurant managers and Zaiqa admin can now reply to a review from
  their dashboard; the customer is notified and the reply shows
  under the comment. Notifications off in Settings still stops new
  in-app notifications.

## v1.4.46 (2026-12-30) Every-button proper workflow audit
- Enumerated every clickable (header, search/chips, categories/filters,
  cards, vendor, cart/checkout/WhatsApp, track, account/notifications,
  manager/staff/admin tabs+actions, plans, auth, footer, download,
  AI, GPS, bottom nav) and added a regression test that fails if any
  inline handler is undefined, any hash link targets a missing route,
  any href="#" dead link returns, or any button is unwired.
- Fixed: plan-card "Register restaurant" opened the customer form
  (now manager registration); 6 resend-code href="#" pseudo-links are
  real buttons; duplicate GPS route button on vendor page removed
  (single position, note beside it); duplicate See All + empty-state
  clear buttons removed (filter bar is the one position); Download
  page "How to install" self-link removed; order button locks as
  "Order recorded" after success and empty-cart taps explain instead
  of erroring; per-dish WhatsApp order now finishes the cross-cart
  warning flow; hero Browse restaurants waits for the grid instead
  of doing nothing while loading; unread bell dot opens Profile
  notifications for every role; Mark all read only shows with unread;
  newsletter subscribe/unsubscribe (handlers existed, no UI) wired in
  the footer; manager overview approved-not-public notice has a real
  Plan & payments button; cart "Continue shopping" duplicate vendor
  link became Browse more restaurants.

## v1.4.45 (2026-12-30) Pending page only until certificate approval
- A manager whose food certificate is missing/pending/rejected/expired
  is stuck on ONE page: Approval pending, showing **at most 2 working
  days** approval time, submitted date and approval-by date. No front
  page, dashboard, restaurant, menu, plan or other page opens before
  admin approval — enforced in the router AND on the server (only
  session, notifications, certificate status/upload, logout and account
  deletion are allowed).
- Notification bell sits top-right on that pending page only (unread
  dot, opens notifications in place); the front page has no
  notification button. Rejected/missing/expired managers re-upload on
  the pending page; after admin approval the dashboard unlocks.

## v1.4.44 (2026-12-30) Food certificate before plan
- Manager registration data now requires an authentic food certificate:
  type (Food Licence / Food Authority / Food Safety / Halal), certificate
  number, issuing authority, future expiry date and the private file.
  It starts `pending`; the registration certificate attaches to the
  first restaurant the manager adds.
- Clear sequence everywhere: Register + certificate -> Add restaurant ->
  Admin verifies certificate -> Choose plan & pay -> Admin approval ->
  public. Manager dashboard Food certificate tab sits before Plan &
  payments, which shows locked until approval.
- Server-enforced: plan payment submission, admin payment approval and
  admin assign-plan are all blocked until an approved, unexpired food
  certificate with file exists for that restaurant. Admin cannot approve
  a certificate missing type/number/authority/expiry/file. Existing
  managers upload in the dashboard; rejected/expired must re-upload.

## v1.4.43 (2026-12-30) Database hardening for high load
- Indexes (`db/migrations/20261230235930_db_hardening.sql`, regenerated
  into `lib/schema-sql.mjs`): vendors status/city/category, menu
  vendor/available, orders vendor/customer/status/date, reviews
  vendor/status, sessions expiry, AI events user/vendor/city, payments,
  notifications, audit, throttle prune. Non-unique and IF NOT EXISTS,
  so building them on live data cannot fail a cold start; nothing is
  dropped or rewritten. The schema generator now forces IF NOT EXISTS
  on later-migration DDL too (it re-runs every cold start).
- No more N+1: vendor lists (public, AI home/search, saved, manager,
  admin) batch hours/menu/reviews/gallery/certificates into 3-5 queries
  total instead of 3-5 per vendor (public list: ~600 -> 4 queries for
  200 vendors). Dish search, payment-reference duplicate check and
  counts are pushed to indexed DB queries.
- Every list is capped: store default limit 1000 / hard cap 5000,
  explicit smaller limits on hot endpoints, `?limit=&offset=` paging on
  `GET /api/vendors` (default 200). Correctness scans that must see
  every row (admin export, account deletion, referenced-upload scan)
  opt in explicitly with `{all:true}` — export stays complete.
- Transactions (one pooled client, rollback on any error): order create
  (locks vendor+dishes, re-validates open/available/price, then
  inserts), payment approve/reject + plan days, vendor create + hours,
  hours replace, update-request approve. Notifications/audit stay after
  commit so a failed notify can never roll back money/orders.
  Duplicate order submissions still collapse via the unique
  `client_request_id`; slug races retry with the next slug.
- Pool/timeouts for serverless: per-instance pool max 2 (clamp 1-5 via
  `PG_POOL_MAX`), 5s connect, 15s statement / 20s query / 5s lock
  timeouts (60s only for cold-start schema DDL), idle 10s, connection
  recycling, one retry for reads after a dropped connection (writes are
  never blindly retried). Empty-filter deletes/bulk-updates are refused.
- Proof: full test suite + `scripts/load-test.mjs` (synthetic pg-mem:
  200 vendors/2,000 dishes/5,000 orders/2,000 reviews; 50 concurrent
  list requests, 20 concurrent duplicate orders -> exactly 1 row, 30
  distinct concurrent orders -> all recorded). pg-mem numbers prove
  query counts and integrity, not production latency.
- Honest free-tier limits: Neon free compute and Vercel Hobby still cap
  real concurrency — total DB connections = warm instances x pool max,
  which is why `DATABASE_URL` must be Neon's POOLED (-pooler) URL and
  the pool stays at 2. Cold starts and Neon scale-to-zero wake-ups add
  latency no code removes; sustained high traffic needs a paid Neon
  compute / Vercel plan, not more pool sockets. Uploads stored as
  Postgres blobs also count against Neon storage.

## v1.4.42 (2026-12-30) Light-mode button colours fixed everywhere
- Complaint: many light-mode buttons looked plain white / mismatched.
  Root causes: secondary buttons (small/ghost/qty/heart/filters/AI
  chips/Manage) were hard-coded white with a near-invisible border
  and inherited text; primary green with white text was 4.38:1;
  the orange count pill 3.50:1 and warn badge 3.46:1; the
  Open-now toggle had no selected fill; admin `.btn.danger` put
  red text on the green fill.
- One token set per theme now drives every button/pill/nav/
  settings/dashboard surface (customer, manager, staff, admin):
  dark text on tinted light surfaces, white text only on dark
  green/amber/danger fills, visible borders, and readable
  selected/hover/focus/disabled states. Dark mode keeps its own
  tokens and is not regressed.
- Regression tests compute WCAG contrast from the shipped tokens
  (all key text pairs >= 4.5:1, light button borders >= 3:1) and
  assert no hard-coded white ghost buttons remain in app.js.

## v1.4.41 (2026-12-30) Download button hides once installed
- On the website (normal browser tab) Download app shows in its
  proper positions: PC header, phone hero beside the highlighted
  For restaurants, Profile panel and the Download page.
- Once Zaiqa is installed on that system every download/install
  option disappears (header, hero, Profile, Download page prompts);
  the phone hero's For restaurants then takes the full row cleanly.
  If the app is deleted/uninstalled, the website shows the Download
  option again.
- Detection is positive-proof only: installed display mode
  (standalone/minimal-ui/fullscreen), iOS `navigator.standalone`,
  the `appinstalled` event, and `getInstalledRelatedApps()` (the
  manifest lists this PWA itself as a `webapp` related application;
  `prefer_related_applications` stays false), re-checked on load,
  focus, pageshow, visibility return and route change.
- Honest limit: a missing `beforeinstallprompt` is not proof of
  install (unsupported browser / ineligible / dismissed), so the
  button stays and leads to manual steps. Safari/Firefox have no
  `getInstalledRelatedApps`, so there detection works while running
  the installed app; in a normal tab the button may still show.

## v1.4.40 (2026-12-30) Role home after login
- One simple Login, four role homes: customer lands on My account
  (browse, saved, cart, track, my orders, notifications, settings),
  manager on the Manager dashboard (overview/status, orders, menu,
  plan & payments, AI insights, restaurant details, hours, gallery,
  requests, certificates, reviews, reports, staff), staff on the
  Staff dashboard (orders + menu availability only), admin on the
  Admin dashboard (overview, approvals, restaurants, accounts, plans,
  payments, locations, AI risk, reports, orders, reviews, messages,
  audit log). Profile & settings and Log out (last) sit in the
  dashboard side foot; manager also gets View as customer.
- Role badge + name on every role home; header/bottom nav name the
  role and open the role home. Team roles no longer see customer
  clutter (Saved, Cart, Orders, For restaurants). Wrong-role routes
  (e.g. customer opening #/admin) show a clear panel with a button
  back to their own home instead of the other role's tools.
- Server `user.home` now matches (customer #/account, manager/staff
  #/manager, admin #/admin); dashboard section deep links
  (#/manager?tab=orders, #/admin?tab=approvals) power the quick
  sequence. Security unchanged: privileged dashboards still need a
  live server-verified session and are never cached/restored offline;
  guests see Login/Register only. SAMPLE honesty unchanged.

## v1.4.39 (2026-12-30) Key action buttons
- For restaurants is highlighted amber in the important position:
  PC main navigation, phone hero under Browse restaurants.
- Download app is a proper secondary button beside it (PC header
  actions, phone hero). One visible set per device; plain footer
  duplicates and the bottom home slim link removed. Footer is
  help/legal only.

## v1.4.38 (2026-12-30) Privacy/Terms spacing
- Legal pages (in-app + standalone) use a centred readable column:
  even paragraph/list spacing, clear heading sequence, no uneven
  gaps; footer Privacy/Terms links sit in a clean row.

## v1.4.37 (2026-12-30) Account deletion position
- Professional/real way: guests see only the public "Account
  deletion" explanation page (footer, last link) — it states no
  account can be deleted there and sign-in is required. The actual
  Delete my account form is signed-in only, in Profile as the
  Danger zone panel at the very bottom (after Log out), password +
  type DELETE. Privacy/Terms wording updated to match.

## v1.4.36 (2026-12-30) Header theme button
- Professional theme option in one proper position: an icon button in
  the header before Account, on PC and phone (no duplicate clutter).
  The icon shows the saved choice (sun = Light, moon = Dark,
  half-circle = System); tapping opens a clean menu with Light,
  Dark and System (match device), check on the current one,
  Esc/outside-tap closes. Same preference as Profile Settings:
  saved on the device for guests and in the account when signed in,
  applied before first paint so there is no flash.

## v1.4.35 (2026-12-30) Phone filter buttons clean grid
- Screenshot fix: Clear filters / All Pakistan / Open now only /
  Nearest (GPS) now sit in proper sequence in a clean 2-column
  grid on phone — equal widths, equal height, even gaps (odd last
  control spans full width). Result count wraps beside the
  Restaurants heading instead of clipping at the edge.

## v1.4.34 (2026-12-30) Map panel colour fix
- Screenshot fix: the vendor map consent panel now matches the dark
  green header/hero theme in both light and dark mode. Restaurant
  name and open/closed pills are dark glass with light readable text
  (were white-on-white in dark theme), the back circle shows its
  arrow, and the centre pin appears only over the loaded map — never
  over the Show map / Show route buttons. Buttons keep sequence:
  Show map primary, route secondary; stacked full-width on phone.

## v1.4.33 (2026-12-30) Smart-search chips clean row
- Phone fix from Hashir's screenshot: “Try smart search” label now sits on its own line and the example chips form one clean swipeable row (no messy uneven wrap, no awkward gaps) at 360/390px; chips keep 44px tap height.

## v1.4.32 (2026-12-30) Smart-search closest fallback fix
- Bug: “sasta karahi” said “closest places shown” but returned 0 — sample/no-match score penalties pushed every place under the fallback score cut.
- Fix: closest fallback never filters itself to zero while places exist (chosen city first, then all Pakistan); honest friendly message when nothing is listed yet; friendly load-error panel with Try again in app.js.

## v1.4.31 (2026-12-30) Zaiqa AI model v1
Personal For You picks (own orders/saved/reviews/searches/time/city,
each card explains why), one-tap reorder at today's prices, smart
Urdu/Roman Urdu/English search (price, diet, halal, open, near),
cart add-ons from real co-orders, honest ETA range with confidence,
Manager AI insights (demand, forecast, sentiment, menu health,
description helper) and Admin AI risk signals (fraud/fake-review
evidence, human review only). Scoring model trains only on real
Zaiqa data with transparent cold start — see docs/AI-MODEL.md.
Per-user isolation, guest = generic + no recording, Profile opt-out
and Delete AI data, exact GPS never leaves the device. AI routes use
a rewrite, so the Vercel function count stays at 11.

## v1.4.53 (2026-12-31) Live-inspect 21 minor fixes
PC bottom-nav duplicate removed, hero contrast, duplicate listings/photos reduced, search disclosure/chips/persistence, vendor menu before map, auth/register/owner/dashboard/theme/location polish.

## v1.4.54 (2026-12-31) Phone restaurant map on top
Restaurant page map moved from the bottom (after menu) to the top
section like PC: back, restaurant header, Location & map, opening
hours, then menu. Compact phone map (230px), Open in OpenStreetMap
and Route from my location grouped under the map once, menu flow
stays clean below.

## v1.4.55 (2026-12-31) One clean button shadow animation
Clicking Save / any button no longer shows double-double animation.
Removed the stacked effects (press scale, 5-property transition,
card/dashboard hover lift, dashboard panel slide-in replaying on
re-render after Save, mobile tap flash). Buttons now have ONE
feedback only: a soft box-shadow on hover and a tighter shadow on
press; flat nav/menu rows keep colour feedback, focus-visible ring
and prefers-reduced-motion respected, light/dark shadows tuned.

## v1.4.57 (2026-12-31) Phone notifications: bell + bottom sheet
Bell proper position in the header before Account (signed-in only;
pending owner only top-right on the pending page; guests no bell).
Unread badge is the true count (99+ past 99). PC dropdown, phone
clean bottom sheet above the bottom nav (320/360/390, list scrolls
inside, close button). Tap marks exactly that one read (optimistic,
offline-queued, double-tap safe) and opens the exact
order/review/dish/payment highlighted; Mark all read zeroes the
badge. Fixed: dead optimistic decrement, stale offline snapshot
reviving the badge, manager payment row missing its highlight
anchor, unread capped at the latest-100 page, owner admin rows
now strictly audience=admin + user_id NULL (pg IS NULL support).
