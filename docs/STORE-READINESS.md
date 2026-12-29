# Zaiqa — Store Readiness (v1.4.0, 2026-12-29)

Store-ready PWA audit + code fixes, done **locally**. Nothing here is a
store submission: developer accounts, fees, signing keys, real
restaurant/operator data and PNG assets are the owner's (checklist at
the end). SAMPLE honesty is kept everywhere: sample listings are
labelled, phone-less, halal-unverified, ordering/reviews off.

## Audit result

| Area | Status | Notes |
|---|---|---|
| Manifest identity | PASS | `id`, name/short_name, description, `lang: en-PK`, `dir: ltr`, `start_url`/`scope: /`, `display: standalone` (+ `display_override`), portrait, theme `#2e7d32`, background `#ffffff`, categories `food/shopping/lifestyle` |
| Manifest icons | PASS (SVG) / OWNER (PNG) | 192×192, 512×512 and maskable entries (`icon-192.svg`, `icon-512.svg`, `icon-maskable.svg`, full-bleed safe-zone art). Push path is UTF-8-only, so no PNG binaries in repo — generate PNGs for stores, see below |
| Screenshots | PASS (illustrative) / OWNER (real) | Narrow 540×960 ×2 + wide 1280×720 SVG previews, each labelled in-image and in the manifest label: “Illustrative preview — sample layout, not a real restaurant”. Replace with real device screenshots (PNG/JPEG) before submission |
| Shortcuts | PASS | Browse restaurants `/#/`, Saved `/#/saved`, My account `/#/account` |
| Related applications | PASS | `related_applications: []`, `prefer_related_applications: false` |
| Installability | PASS (code) | Manifest linked, viewport + `viewport-fit=cover`, theme-color, `mobile-web-app-capable`, apple-mobile-web-app meta, apple-touch-icon (incl. 192/512), service worker (`public/sw.js`: cache-first shell incl. legal pages, network-first API, offline shell fallback, waiting-worker update), HTTPS assumed from Vercel. Final proof = live Lighthouse/install prompt after deploy |
| Privacy policy | PASS (code) / OWNER (identity) | Full policy at `public/privacy.html` (store URL `/privacy.html`) + in-app `#/privacy`; data inventory, third parties, retention, rights, deletion limits, dated 2026-12-29. Operator name/address/privacy email + exact retention periods are `[OWNER TO FILL]` placeholders — no invented data |
| Terms | PASS (code) / OWNER (identity) | `public/terms.html` + `#/terms`; ordering/payment honesty, reviews, manager plans, liability. Operator/support/governing-law/refund placeholders for owner |
| Delete account | PASS | `POST /api/auth/delete-account` + Profile UI (password + type DELETE, CSRF-protected, rate-limited). Customer/staff: sessions revoked; account, saved, reviews, notifications, uploads (incl. blob bytes) deleted; contact/newsletter rows for the email deleted; reports/flags/audit anonymised. Manager refused with transfer/close route; owner refused (env-controlled). Web deletion page: `/delete-account.html`. Honest limit: order intents aren't account-linked and WhatsApp messages can't be recalled — documented in policy/UI/response |
| Data safety declarations | PASS (filled below) | Owner copies into Play Console / App Store Connect and re-checks against live behaviour |
| Age rating / content | PASS (notes below) | Questionnaire answers prepared; final rating is the stores' |
| Permissions | PASS | None requested — see audit below |
| Version sync | PASS | 1.4.0 in `package.json`, `lib/core.mjs`, `public/version.json`, `public/update.js`, `public/sw.js`, tests |
| Tests/build | PASS | `npm test` + `npm run build` (counts in the ship report) |

## PNG icons/screenshots for stores (owner step)

The repo ships SVG only because the push tool is UTF-8-only. Before a
Play (TWA) or App Store (wrapper) submission, generate PNGs from the
SVGs on a machine with a rasteriser, e.g.:

```sh
# any one of: rsvg-convert, Inkscape, ImageMagick, or a browser export
rsvg-convert -w 192 -h 192 public/icon-192.svg      -o icon-192.png
rsvg-convert -w 512 -h 512 public/icon-512.svg      -o icon-512.png
rsvg-convert -w 512 -h 512 public/icon-maskable.svg -o icon-maskable-512.png
rsvg-convert -w 1024 -h 1024 public/icon-512.svg    -o icon-1024.png   # App Store
```

Then: add the PNG entries to `site.webmanifest` (keep SVG too), put a
real PNG `apple-touch-icon` (180×180) in `index.html` (iOS ignores SVG
touch icons on older versions), and replace the illustrative SVG
screenshots with real PNG/JPEG device screenshots showing real (or
clearly Sample-labelled) listings — stores reject misleading
screenshots, and Play requires PNG/JPEG screenshots anyway.

## Packaging routes (owner decision)

- **Google Play:** Trusted Web Activity (Bubblewrap/PWABuilder) over
  the production HTTPS domain + Digital Asset Links
  (`/.well-known/assetlinks.json` with the signing-key fingerprint).
  Needs: Play developer account + fee, signing keystore (back it up —
  losing it loses the listing), custom domain strongly recommended.
- **Apple App Store:** no TWA equivalent; needs a native wrapper
  (e.g. Capacitor/WKWebView) with real native value or Apple may
  reject as a repackaged website (guideline 4.2). Needs: Apple
  Developer account + annual fee, Mac/Xcode or CI, signing certs.
- **Payments warning:** manager listing plans are paid manually
  (bank/JazzCash/Easypaisa reference + proof). Inside a store app,
  Google Play / Apple billing policies may require their billing for
  digital services — get a policy check (or keep manager payment
  flows web-only) before submitting. Customer food payment is to the
  restaurant directly (physical goods/service), not in-app purchase.

## Data safety — Google Play declaration (filled from code)

Encryption in transit: **Yes** (HTTPS/TLS via Vercel; Brevo/Unsplash/
WhatsApp links are HTTPS). Data deletion: **Yes** — in-app
(Profile → Delete my account) + web page `/delete-account.html`.
No data is sold. No advertising/analytics SDKs.

| Play data type | Collected | Shared | Required/optional | Purpose | Notes |
|---|---|---|---|---|---|
| Name | Yes | With restaurant on order | Required for account/order | Account, order fulfilment | Account name; order name typed per order |
| Email address | Yes | Brevo (sending codes) | Required for account; optional newsletter/contact | Account, communications | Verification/login/reset/setup emails |
| Phone number | Yes (order + restaurant listing) | With restaurant (WhatsApp order); listing phone is public | Required to order; managers provide listing number | Order fulfilment, listing contact | No phone account registration |
| Address | Yes (delivery address typed per order; restaurant address public) | With restaurant on order | Required to order | Delivery | Not device location |
| Precise/approx. location | **No** | — | — | — | No geolocation API used |
| User IDs | Yes (account id, role) | No | Required for account | Account, saved/reviews | Internal numeric id |
| Purchase history | Yes (order intents: items/totals; manager plan payments) | Order with that restaurant; plan payment owner-only | Required to order/subscribe | Fulfilment, subscription | No card/payment-gateway data collected |
| Financial info (payment references/proofs) | Yes (managers only) | No (owner-only) | Required for manager plan | Subscription verification | Manual reference/proof image; private |
| Photos/files uploaded | Yes (managers: proof/certificate/gallery/menu images) | Gallery/menu public after approval; proofs/certificates never public | Optional/required per flow | Listing, verification | File picker only; no camera permission |
| Messages / other user content | Yes (reviews, contact messages, reports, order instructions) | Reviews public (no name); order instructions to restaurant | Optional | Reviews, support, moderation | Flag/report tools exist |
| App interactions / saved items | Yes (saved places) | No | Optional | App functionality | No analytics tracking |
| Device or other IDs | **No** | — | — | — | No advertising ID, no fingerprinting |
| IP address | Hashed only (HMAC) for rate-limiting, pruned ~24h | Hosting/email/image CDNs see IP as normal web traffic | Automatic | Fraud/abuse prevention, security | Declare under security/fraud prevention if the form asks; raw IP not stored by the app |
| Diagnostics/crash logs | No app-level collection | Vercel platform logs may exist (owner: check Vercel settings) | — | — | No crash SDK in code |

## App Privacy — Apple declaration (filled from code)

- **Data linked to you:** contact info (name, email, phone for
  orders), user content (reviews, messages, uploads), identifiers
  (account id), purchases (order intents, manager plan payments),
  usage data limited to saved places. Purposes: app functionality,
  account management, customer support, fraud prevention.
- **Data not linked to you:** none claimed beyond hashed-IP throttle
  records (security) — if unsure in App Store Connect, declare IP
  under diagnostics/security rather than omitting.
- **Tracking:** No. No third-party advertising/analytics, no
  cross-app tracking, no data brokers.
- **Third parties:** Vercel (hosting), Neon/Postgres (database),
  Brevo (email), WhatsApp (order chat, user-initiated), Unsplash
  (generic food images). Privacy policy URL: `/privacy.html`;
  account deletion is in-app + `/delete-account.html`.

## Age rating / content notes

- Content: restaurant directory, menus, user reviews. No violence,
  sexual content, gambling, alcohol/tobacco promotion, or
  unrestricted web access in-app (external links: WhatsApp, maps and
  restaurant photo links).
- User-generated content: **Yes** (reviews, reports, manager
  listings/photos) — with flag/report, admin moderation, suspend and
  delete tools. Answer UGC questions honestly in both questionnaires.
- Expected outcome: Play “Everyone”/low maturity and Apple 4+ are
  plausible, but UGC + ordering answers decide it — do not pre-claim a
  rating in listing copy.
- Target audience: general/adult food customers and restaurant
  managers; **not** directed at children. Do not enrol in
  Designed-for-Families / Kids categories.
- Account creation: yes (email + OTP). Location sharing: no.
  Digital purchases: none in-app (manual manager payments — see
  payments warning above).

## Permissions audit

| Permission | Requested? | Evidence |
|---|---|---|
| Camera | No | No `getUserMedia`; manager uploads use `<input type=file accept=.png,.jpg,.jpeg,.pdf>` (picker) |
| Microphone | No | No audio APIs |
| Location | No | No `navigator.geolocation`; city is user-picked, address is typed |
| Notifications | No | No `Notification.requestPermission`, no push subscription; in-app notices only |
| Contacts/files/contacts sync | No | Only user-picked upload files |
| Storage/cookies | Web only | HttpOnly session cookie; localStorage cart/city; sessionStorage update flag |

A TWA/wrapper should therefore declare **no Android permissions**
beyond INTERNET (default) and no iOS usage-description strings,
unless the wrapper adds native features.

## Remaining store blockers — owner's, not code

1. Fill every `[OWNER TO FILL]` in `public/privacy.html`,
   `public/terms.html`, `public/delete-account.html` and the in-app
   `#/privacy` / `#/terms`: operator legal name, postal address,
   privacy/support email, exact retention periods (orders, contact,
   payment proofs, audit, backups), governing law, manager-plan
   refund policy. **Do not submit with placeholders showing.**
2. Real restaurant data for the sale (name, menu, prices, phone/
   WhatsApp, hours, address, photos, halal status) — none invented
   here; SAMPLE listings stay labelled until replaced/marked real.
3. Production env in Vercel: `DATABASE_URL`, `ADMIN_EMAIL`,
   `ADMIN_PASSWORD`, `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`
   (+ optional `BREVO_SENDER_NAME`, `THROTTLE_SALT`, `APP_URL`).
   Registration/OTP/reset stay honestly paused (503) until Brevo is set.
4. Custom domain + HTTPS on it (canonical/OG/sitemap URLs currently
   point at the Vercel subdomain — update them with the domain).
5. PNG icons (192/512/maskable/1024 + 180 apple-touch) and real
   PNG/JPEG screenshots; add PNG entries to the manifest.
6. Google Play developer account + fee; TWA build (Bubblewrap/
   PWABuilder), signing keystore + backup, `assetlinks.json`.
7. Apple Developer account + annual fee and a wrapper strategy that
   passes guideline 4.2, if iOS is wanted.
8. Store listing copy, category (Food & Drink), support URL/email,
   data-safety + age-rating questionnaires (use tables above),
   payments-policy check for manager subscriptions.
9. Live verification after deploy: install prompt/Lighthouse PWA
   audit, offline open, register→OTP→order→delete-account on a real
   phone, privacy/terms/delete URLs reachable without login.
