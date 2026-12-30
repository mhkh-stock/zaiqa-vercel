# Zaiqa AI Model v1 (v1.4.31)

Research basis: in food-delivery apps AI pays off first in
personalization, natural-language/intent search, ETA/prep prediction,
fraud/risk scoring with human review, catalogue quality, review
sentiment/themes and demand forecasting. Zaiqa AI v1 implements those
with a fast server-side scoring model — no external LLM, no fake
"trained on millions" claim.

## What it does

- **For You recommendations** — own orders, saved places, reviews,
  opted-in searches/views, time of day, chosen/GPS city. Every card
  explains why. Reorder adds the last order at today's prices.
- **Smart search** — Urdu script, Roman Urdu and English intent:
  price ("under 800", "500 se kam"), cheap/sasta, veg/sabzi, halal,
  open/khula, delivery, near/qareeb (distance sorted on-device from
  GPS), spicy/masala, sweet/meetha, breakfast/nashta, late/raat,
  family, category and city. Hard filters are deterministic; no exact
  match shows closest places and says so.
- **Cart add-ons** — same-restaurant co-occurrence from real orders,
  then drink/sweet/side complements, then popularity.
- **Honest ETA** — stated delivery time, historical delivered median
  when samples exist, basket prep, coarse rounded distance. Always a
  range with confidence and basis; restaurant confirms on WhatsApp.
- **Manager insights** — demand by hour/day, 30-day trend, 7-day
  forecast with confidence, top dishes, repeat-customer %, review
  sentiment/themes, menu-health issues, menu description drafts from
  manager-supplied facts only (never invents halal/ingredients).
- **Admin risk signals** — duplicate review text, rating/text
  mismatch, flagged/unverified reviews, review bursts, cancelled-order
  patterns, shared phone across accounts, payment-reference reuse,
  many listing reports. Evidence + score for human review only; AI
  never auto-suspends, deletes or rejects.

## Training data and cold start

Trained only on real Zaiqa rows: delivered orders, active reviews,
saved places, menus, and opted-in AI events. Scores recompute from
live data, so the model improves as real orders/reviews grow. With
little data it says "cold start" and uses open-now, city, Bayesian
rating and popularity rules. Sample listings are labelled previews,
ranked lower, and never reorderable/orderable.

## Privacy and security

- Personal profile is scoped to the signed-in customer only; another
  account's orders/saved/reviews/events can never enter it.
- Guests: generic picks, no AI event recording.
- Opt-out in Profile → Settings: generic picks, no recording, orders
  not used for personal picks. Delete AI data removes AI events and
  turns AI off (order records stay for My orders/tracking).
- AI events store query/city/category/vendor/dish IDs only, max
  180 days. Exact GPS never leaves the device; ETA uses only a
  rounded distance number.
- Manager AI is own-restaurant only, aggregate, no customer PII.
  Admin risk evidence never exposes phone numbers.
- AI endpoints are never service-worker cached; rate-limited;
  manager/admin AI requires live role-verified session.

## Optional LLM later

A provider LLM can later polish menu descriptions or chat search,
behind the same opt-out, with no personal data sent by default.
Deterministic hard filters (price, diet, halal, open) must stay
rule-based so the model can never talk its way past them.
