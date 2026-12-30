# Zaiqa — Store Listing Copy (v1.4.1, 2026-12-29)

Copy-ready listing text for Google Play and the Apple App Store.
Operator: **Muhammad Hashir, Pakistan** · Support:
**mhkh3200@gmail.com** · Privacy policy: `/privacy.html` · Terms:
`/terms.html` · Account deletion: `/delete-account.html` (prepend the
production domain). Honesty rules kept in the copy: sample listings are
labelled, halal status is shown as verified / as-listed / not verified,
ordering is a WhatsApp message the restaurant confirms, and Zaiqa takes
no online payment. Do not add ratings, download counts, city coverage
or restaurant names that are not real and live.

## Google Play

- **App title** (22/30 chars): `Zaiqa — Taste Pakistan`
- **Short description** (80/80 chars):
  `Find restaurants across Pakistan: menus, PKR prices, hours, honest halal status.`
- **Category:** Food & Drink · **Tags:** restaurants, food delivery,
  local food (pick from Play's list at submission)
- **Contact email:** mhkh3200@gmail.com
- **Privacy policy URL:** `https://<production-domain>/privacy.html`
- **Account deletion URL (Play data-safety form):**
  `https://<production-domain>/delete-account.html`

### Full description (Play, 1797/4000 chars)

```text
Zaiqa helps you find food businesses across Pakistan — restaurants,
karahi houses, BBQ spots, sweet shops and more — with menus, PKR
prices and opening hours in one place.

WHAT YOU CAN DO
• Browse and search approved listings by city, category or dish
• See the full menu with PKR prices before you order
• Check opening hours, including places open late
• See halal status shown honestly: "Halal verified by Zaiqa",
  "as listed by restaurant", or "not verified" — never guessed
• Save your favourite places (free customer account)
• Read and write customer reviews
• Order by WhatsApp: Zaiqa records your order and opens a pre-filled
  WhatsApp message to the restaurant, which confirms availability,
  price and delivery in the chat. You pay the restaurant directly
  (for example cash on delivery) — Zaiqa takes no online payment.

HONEST LISTINGS
Listings marked "Sample" are examples that show how Zaiqa looks. They
are not real restaurants, have no real phone number, are not
halal-verified, and cannot take orders or reviews. Real listings are
reviewed by the Zaiqa team before they appear, and menu, price and
halal details remain the restaurant's responsibility — the restaurant's
WhatsApp confirmation is the final word for your order.

PRIVACY, PLAINLY
No advertising, no third-party analytics trackers, no location
permission, and your data is never sold. Browsing needs no account.
You can delete your account in the app at any time
(Profile → Delete my account) — customers, staff and restaurant
managers alike.

FOR RESTAURANTS
Own a food business? Register — “I own a restaurant” (same easy steps as customers), then in your Profile: add restaurant, choose plan, pay admin, admin approval → public:
list your restaurant, manage your menu and hours, and receive WhatsApp orders.

Zaiqa is operated by Muhammad Hashir, Pakistan.
Support: mhkh3200@gmail.com
```

### Release notes (v1.4.1, 299/500 chars)

```text
Store-ready update: full privacy policy and terms with operator and
support details, account deletion for customers, staff and managers
(manager listings are unassigned and taken offline, never deleted),
and honest illustrative previews. Sample listings stay clearly
labelled and cannot take orders.
```

## Apple App Store

- **Name** (22/30 chars): `Zaiqa — Taste Pakistan`
- **Subtitle** (27/30 chars): `Menus, hours & halal status`
- **Promotional text** (152/170 chars):
  `Browse approved food businesses across Pakistan, check menus and opening hours, save favourites, and order on WhatsApp — paying the restaurant directly.`
- **Keywords** (67/100 chars):
  `restaurant,food,pakistan,karahi,bbq,halal,menu,delivery,desi,sweets`
- **Primary category:** Food & Drink · **Secondary:** Lifestyle
- **Support URL:** `https://<production-domain>/#/contact`
- **Marketing URL (optional):** `https://<production-domain>/`
- **Privacy policy URL:** `https://<production-domain>/privacy.html`
- **Description:** reuse the Play full description above (same honesty
  wording; it fits Apple's 4000-char limit).
- **What's New:** reuse the v1.4.1 release notes above.
- **Reviewer notes (draft):** "Zaiqa is a directory of food businesses
  in Pakistan. Listings marked Sample are examples only and cannot
  take orders. Ordering opens WhatsApp to the restaurant; payment is
  to the restaurant directly, outside the app. Customer accounts are
  self-registered by email code; manager/staff accounts are created
  by the operator — a demo manager account can be provided on
  request. Account deletion: Profile → Delete my account, and
  /delete-account.html." (Owner: provide a real demo account to the
  reviewer if asked; never invent credentials in this file.)

## Data safety / App Privacy (summary — full tables in STORE-READINESS.md)

- Data collected: name, email, phone + delivery address (per order),
  account ID, order intents, saved places, reviews/messages, manager
  uploads and manual payment references/proofs. Precise location is tap-only and on-device (shared only via a user-tapped Google route or a GPS pin kept in a submitted delivery address),
  no device/advertising IDs, no analytics or ads SDKs, data not sold,
  encrypted in transit (HTTPS).
- Shared: order details with the restaurant ordered from (via
  WhatsApp); Vercel (hosting), Neon/Postgres (database), Brevo
  (account emails), Unsplash (generic food photos).
- Deletion: in-app for customers, staff and managers (password +
  type DELETE) plus the web deletion page; limits (guest order
  records, WhatsApp chats already sent, 30-day backup rotation) are
  stated in the privacy policy.
- Permissions: internet + tap-only location for nearest city/distance/route/delivery pin (no camera, microphone, notifications or contacts).
- Age rating: answer the questionnaires honestly — user-generated
  content (reviews, manager listings/photos) with flag/report and
  moderation; not directed at children; no gambling/alcohol/tobacco
  promotion. Do not pre-claim a rating in listing copy.

## Graphics — what exists and what the owner must still produce

In repo (SVG, text-only push path):

| Asset | File | Notes |
|---|---|---|
| Icon 192 / 512 / maskable | `public/icon-192.svg`, `public/icon-512.svg`, `public/icon-maskable.svg` | In the PWA manifest; rasterise for stores |
| Phone previews 540×960 ×2 | `public/screenshot-home.svg`, `public/screenshot-vendor.svg` | **Illustrative previews, labelled in-image** ("Sample layout — not a real restaurant") |
| Wide preview 1280×720 | `public/screenshot-wide.svg` | Same illustrative labelling |

Before submission the owner must (stores reject misleading or
wrong-format graphics; Play requires PNG/JPEG screenshots):

1. Rasterise icons: Play 512×512 PNG, Apple 1024×1024 PNG,
   apple-touch 180×180 PNG; add PNG entries to `site.webmanifest`.
2. Replace the illustrative SVG previews with **real PNG/JPEG device
   screenshots** of the live app showing real listings (or clearly
   Sample-labelled ones). Do not submit the illustrative SVGs, or
   rasterised copies of them, as if they were real screenshots.
3. Play feature graphic 1024×500 PNG/JPEG (not in repo).

## Android (TWA) asset links — template, must be completed by owner

`public/.well-known/assetlinks.json` ships as a **template** with
explicit placeholders (`REPLACE_WITH_ANDROID_PACKAGE_NAME`,
`REPLACE_WITH_SHA256_SIGNING_CERT_FINGERPRINT`). A placeholder
fingerprint can never verify, so the TWA will not claim the domain
until the owner:

1. Builds the signed Android app (Bubblewrap/PWABuilder) and fixes the
   real package name (e.g. `pk.zaiqa.app` — owner's choice, permanent).
2. Puts the **signing certificate SHA-256 fingerprint** (Play App
   Signing key, from Play Console → App integrity) into the file.
3. Deploys and verifies
   `https://<production-domain>/.well-known/assetlinks.json` returns
   the JSON (not the app shell) before submitting.

## Remaining external blockers (not code)

1. Production domain + HTTPS; update canonical/OG/sitemap/manifest
   URLs and the listing URLs above from the Vercel subdomain.
2. Real restaurant data for launch listings (name, menu, prices,
   phone/WhatsApp, hours, address, photos, halal status) — sample
   listings stay labelled until then.
3. PNG icons, real screenshots, Play feature graphic (above).
4. Google Play developer account + fee, signing keystore (backed up),
   completed `assetlinks.json`, data-safety + age-rating forms.
5. Apple Developer account + annual fee and a wrapper with real
   native value (guideline 4.2), if iOS is wanted.
6. Production env in Vercel (`DATABASE_URL`, `ADMIN_EMAIL`,
   `ADMIN_PASSWORD`/setup token, `BREVO_API_KEY`,
   `BREVO_SENDER_EMAIL`) so registration/OTP/reset work live.
7. Payments-policy check: manager listing plans are paid manually
   outside the app; confirm Play/Apple billing rules (or keep manager
   payment flows web-only) before submitting.
8. Retention periods in the privacy policy are enforced by the
   operator manually — there is no automatic pruning job yet.
9. Live verification after deploy: install prompt, offline open,
   register → order → delete-account on a real phone, legal and
   assetlinks URLs reachable without login.
