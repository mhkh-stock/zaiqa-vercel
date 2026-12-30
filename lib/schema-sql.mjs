// GENERATED from db/migrations/ (20261211210000_init.sql, 20261229153000_password_reset.sql, 20261229154500_indexes.sql, 20261229170000_admin_setup.sql, 20261229180000_customer_orders.sql, 20261229210000_role_workflows.sql, 20261229213000_account_settings.sql, 20261230110000_v1419_p1.sql, 20261230120000_v1420_p2.sql, 20261230230000_v1426_locations.sql, 20261230233000_v1428_gps.sql, 20261230235900_v1431_ai.sql, 20261230235930_db_hardening.sql, 20261231235900_v1444_food_certificate.sql, 20261231235930_v1447_notifications.sql) by scripts/gen-schema-sql.mjs.
// Do not hand-edit except seed guards noted below; regenerate after any
// migration change. DDL is idempotent (IF NOT EXISTS); SEED runs once,
// guarded by the _schema_seed marker in lib/db.mjs, and every insert also
// carries ON CONFLICT DO NOTHING / NOT EXISTS so a pre-migrated database
// is not duplicated.
export const DDL_SQL = `-- Zaiqa initial schema (Postgres port of the SQLite schema + phase-2
-- tables) + honest seed. SAMPLE vendors: labelled, no phone, halal unverified, ordering disabled.
-- No accounts/passwords are seeded. Owner comes from env at first sign-in.
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE, phone TEXT UNIQUE,
  contact_type TEXT, role TEXT NOT NULL DEFAULT 'customer'
    CHECK (role IN ('owner','manager','staff','customer')),
  password_hash TEXT NOT NULL, salt TEXT NOT NULL,
  verified INTEGER NOT NULL DEFAULT 0,
  verification_code_hash TEXT, verification_expires_at TIMESTAMPTZ,
  verification_attempts INTEGER NOT NULL DEFAULT 0,
  login_code_hash TEXT, login_code_expires_at TIMESTAMPTZ,
  login_code_attempts INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS sessions (
  id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE, csrf_token TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS vendors (
  id SERIAL PRIMARY KEY, manager_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, category TEXT NOT NULL, city TEXT NOT NULL,
  area TEXT DEFAULT '', address TEXT DEFAULT '', description TEXT DEFAULT '',
  delivery_phone TEXT DEFAULT '', google_maps_url TEXT DEFAULT '',
  primary_image_url TEXT DEFAULT '', banner_url TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','approved','pending_update','rejected','suspended')),
  open INTEGER NOT NULL DEFAULT 1, delivery_enabled INTEGER NOT NULL DEFAULT 0,
  delivery_fee_pkr INTEGER NOT NULL DEFAULT 0, min_order_pkr INTEGER NOT NULL DEFAULT 0,
  delivery_time TEXT DEFAULT '', subscription_plan TEXT,
  subscription_expires_at TIMESTAMPTZ, approved_at TIMESTAMPTZ,
  rejection_reason TEXT, suspension_reason TEXT,
  halal_declared INTEGER NOT NULL DEFAULT 0, halal_verified INTEGER NOT NULL DEFAULT 0,
  payment_methods TEXT NOT NULL DEFAULT 'Cash on Delivery',
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS vendor_update_requests (
  id SERIAL PRIMARY KEY, vendor_id INTEGER NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  manager_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  fields_json TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','approved','rejected')),
  admin_note TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), decided_at TIMESTAMPTZ);
CREATE TABLE IF NOT EXISTS menu_items (
  id SERIAL PRIMARY KEY, vendor_id INTEGER NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  name TEXT NOT NULL, description TEXT DEFAULT '', price_pkr INTEGER NOT NULL CHECK (price_pkr>=0),
  category TEXT DEFAULT '', image_url TEXT DEFAULT '', available INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS gallery_items (
  id SERIAL PRIMARY KEY, vendor_id INTEGER NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  url TEXT NOT NULL, caption TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','approved','rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS plans (
  id SERIAL PRIMARY KEY, name TEXT NOT NULL UNIQUE, days INTEGER NOT NULL CHECK (days>=1),
  price_pkr INTEGER NOT NULL CHECK (price_pkr>=0), published INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS payments (
  id SERIAL PRIMARY KEY, manager_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vendor_id INTEGER REFERENCES vendors(id) ON DELETE SET NULL,
  plan TEXT NOT NULL, amount_pkr INTEGER NOT NULL, method TEXT NOT NULL,
  reference_text TEXT, proof_path TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  admin_note TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), decided_at TIMESTAMPTZ);
CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_reference ON payments (LOWER(reference_text))
  WHERE status IN ('pending','approved') AND reference_text IS NOT NULL AND reference_text <> '';
CREATE TABLE IF NOT EXISTS certificates (
  id SERIAL PRIMARY KEY, manager_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vendor_id INTEGER REFERENCES vendors(id) ON DELETE SET NULL, cert_type TEXT NOT NULL,
  file_path TEXT, status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','approved','rejected')),
  admin_note TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), decided_at TIMESTAMPTZ);
CREATE TABLE IF NOT EXISTS staff_assignments (
  id SERIAL PRIMARY KEY, staff_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vendor_id INTEGER NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE(staff_id,vendor_id));
CREATE TABLE IF NOT EXISTS reviews (
  id SERIAL PRIMARY KEY, vendor_id INTEGER NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  customer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  food INTEGER NOT NULL CHECK (food BETWEEN 1 AND 5),
  hygiene INTEGER NOT NULL CHECK (hygiene BETWEEN 1 AND 5),
  value_rating INTEGER NOT NULL CHECK (value_rating BETWEEN 1 AND 5),
  overall INTEGER NOT NULL CHECK (overall BETWEEN 1 AND 5),
  delivery INTEGER CHECK (delivery IS NULL OR delivery BETWEEN 1 AND 5),
  comment TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active','flagged','deleted')),
  flag_score INTEGER NOT NULL DEFAULT 0, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS review_flags (
  id SERIAL PRIMARY KEY, review_id INTEGER NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  reporter_id INTEGER REFERENCES users(id) ON DELETE SET NULL, reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS contact_messages (
  id SERIAL PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL,
  subject TEXT DEFAULT '', message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS newsletter_subscribers (
  id SERIAL PRIMARY KEY, email TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS audit_log (
  id SERIAL PRIMARY KEY, actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  actor_role TEXT, action TEXT NOT NULL, target_type TEXT, target_id INTEGER,
  details TEXT DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS vendor_hours (
  id SERIAL PRIMARY KEY, vendor_id INTEGER NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  open_time TEXT, close_time TEXT, closed INTEGER NOT NULL DEFAULT 0,
  UNIQUE(vendor_id,day_of_week));
CREATE TABLE IF NOT EXISTS listing_reports (
  id SERIAL PRIMARY KEY, vendor_id INTEGER NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  menu_item_id INTEGER REFERENCES menu_items(id) ON DELETE SET NULL,
  reporter_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  type TEXT NOT NULL, message TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS saved_vendors (
  id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vendor_id INTEGER NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE(user_id,vendor_id));
CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY, audience TEXT NOT NULL, user_id INTEGER,
  type TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '',
  is_read INTEGER NOT NULL DEFAULT 0, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS order_intents (
  id SERIAL PRIMARY KEY, vendor_id INTEGER NOT NULL REFERENCES vendors(id),
  customer_name TEXT NOT NULL, customer_phone TEXT NOT NULL,
  delivery_address TEXT NOT NULL, instructions TEXT NOT NULL DEFAULT '',
  payment_method TEXT NOT NULL, items_json TEXT NOT NULL,
  items_total_pkr INTEGER NOT NULL, delivery_fee_pkr INTEGER NOT NULL,
  grand_total_pkr INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'sent_to_whatsapp',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS uploads (
  id SERIAL PRIMARY KEY, key TEXT NOT NULL UNIQUE,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, mime TEXT NOT NULL, visibility TEXT NOT NULL DEFAULT 'private',
  size_bytes INTEGER NOT NULL DEFAULT 0, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS throttle_events (
  id SERIAL PRIMARY KEY, kind TEXT NOT NULL, ip_hash TEXT NOT NULL, created_at BIGINT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_throttle ON throttle_events (kind,ip_hash,created_at);
CREATE INDEX IF NOT EXISTS idx_vendors_status ON vendors (status,is_demo);
CREATE INDEX IF NOT EXISTS idx_menu_vendor ON menu_items (vendor_id);
CREATE INDEX IF NOT EXISTS idx_reviews_vendor ON reviews (vendor_id,status);


-- v1.2.4 password reset: hashed token + expiry + attempts on users.
ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_token_hash TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_expires_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_attempts INTEGER NOT NULL DEFAULT 0;
-- v1.3.2 small-bug sweep: indexes for the queries the app actually runs
-- (notifications, orders, payments, uploads, saved, reports) so they stay
-- fast as real restaurant data grows. Non-unique on purpose: creating
-- them can never fail on existing duplicate rows.
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications (user_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_audience ON notifications (audience, id DESC);
CREATE INDEX IF NOT EXISTS idx_order_intents_vendor ON order_intents (vendor_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_payments_manager ON payments (manager_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_certificates_manager ON certificates (manager_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_uploads_owner ON uploads (owner_id);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_vendors_manager ON vendors (manager_id);
CREATE INDEX IF NOT EXISTS idx_gallery_vendor_status ON gallery_items (vendor_id, status);
CREATE INDEX IF NOT EXISTS idx_saved_user ON saved_vendors (user_id);
CREATE INDEX IF NOT EXISTS idx_reports_vendor_status ON listing_reports (vendor_id, status);
CREATE INDEX IF NOT EXISTS idx_reviews_customer ON reviews (customer_id);
CREATE INDEX IF NOT EXISTS idx_update_requests_vendor ON vendor_update_requests (vendor_id, status);
-- v1.3.4 one-time admin bootstrap marker. Setup token itself lives only
-- in ADMIN_SETUP_TOKEN env and is never stored; this row disables setup.
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY, value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
ALTER TABLE order_intents ADD COLUMN IF NOT EXISTS customer_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_order_intents_customer ON order_intents (customer_id, id DESC);
-- v1.4.4 authentic role workflows. ALTERs first, indexes after (never
-- index a column that does not exist yet on the live DB).
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS subscription_started_at TIMESTAMPTZ;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS plan_days INTEGER;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS note TEXT DEFAULT '';
ALTER TABLE plans ADD COLUMN IF NOT EXISTS description TEXT DEFAULT '';
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS order_id INTEGER REFERENCES order_intents(id) ON DELETE SET NULL;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS verified_order INTEGER NOT NULL DEFAULT 0;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS photo_url TEXT DEFAULT '';
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS photo_status TEXT NOT NULL DEFAULT 'none';
ALTER TABLE order_intents ADD COLUMN IF NOT EXISTS tracking_token_hash TEXT;
ALTER TABLE order_intents ADD COLUMN IF NOT EXISTS status_updated_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_reviews_order ON reviews (order_id);
CREATE INDEX IF NOT EXISTS idx_reviews_photo_status ON reviews (photo_status);
CREATE INDEX IF NOT EXISTS idx_order_intents_status ON order_intents (status, id DESC);
-- v1.4.7 professional account settings (ALTERs only, before any index use).
ALTER TABLE users ADD COLUMN IF NOT EXISTS theme_preference TEXT NOT NULL DEFAULT 'system';
ALTER TABLE users ADD COLUMN IF NOT EXISTS location_enabled INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN IF NOT EXISTS notifications_enabled INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN IF NOT EXISTS language_preference TEXT NOT NULL DEFAULT 'en';
-- v1.4.19 P1 fixes. ALTERs first, indexes after (never index a column
-- that does not exist yet on the live DB). UPDATEs are idempotent and
-- run with the DDL on every cold start (see scripts/gen-schema-sql.mjs).
-- Plan clock pause: paid/assigned days for a not-yet-approved vendor are
-- banked here and only start counting on admin approval.
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS subscription_pending_days INTEGER NOT NULL DEFAULT 0;
-- Invited manager/staff accounts must activate via the setup-code form
-- (set their own password); the plain verify form must not create a
-- session for them. Backfill only accounts created before this release:
-- newer invited accounts are flagged at insert, and newer self-registered
-- managers must stay on the normal verify path.
ALTER TABLE users ADD COLUMN IF NOT EXISTS setup_pending INTEGER NOT NULL DEFAULT 0;
UPDATE users SET setup_pending=1 WHERE verified=0 AND role IN ('manager','staff')
  AND created_at < '2026-12-30T06:00:00Z';
-- Order idempotency: one recorded order per client request id (scoped
-- hash of vendor + phone + client id, computed in lib/core.mjs).
ALTER TABLE order_intents ADD COLUMN IF NOT EXISTS client_request_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_order_intents_client_request
  ON order_intents (client_request_id) WHERE client_request_id IS NOT NULL;
-- unsubscribe also needs an emailed token (or the signed-in owner of
-- the address). Rows created before this release were subscribed
-- under the old single-step form, so they stay confirmed.
ALTER TABLE newsletter_subscribers ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'confirmed';
ALTER TABLE newsletter_subscribers ADD COLUMN IF NOT EXISTS token_hash TEXT;
ALTER TABLE newsletter_subscribers ADD COLUMN IF NOT EXISTS unsubscribe_token_hash TEXT;
ALTER TABLE newsletter_subscribers ADD COLUMN IF NOT EXISTS token_expires_at TIMESTAMPTZ;
ALTER TABLE newsletter_subscribers ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ;
-- Manager orders/reports/requests are queried per vendor now.
CREATE INDEX IF NOT EXISTS idx_order_intents_vendor ON order_intents (vendor_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_listing_reports_vendor ON listing_reports (vendor_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_vendor_update_requests_vendor ON vendor_update_requests (vendor_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_uploads_owner_created ON uploads (owner_id, created_at);
-- v1.4.26 admin-managed locations. Front selector + manager city
-- dropdown read this table; vendors.city stays the display name so
-- existing listings/search keep working. Seeding/backfill of known
-- cities happens in lib/core.mjs ensureLocations() (runs on live DB
-- too, where the one-time seed marker is already applied).
CREATE TABLE IF NOT EXISTS locations (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 100,
  published INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS idx_locations_name_lower ON locations (LOWER(name));
CREATE INDEX IF NOT EXISTS idx_locations_published_sort ON locations (published, sort_order, name);
-- v1.4.28 GPS: optional city-centre coordinates (admin-managed) and
-- optional restaurant pin coordinates (manager-supplied). A customer's
-- exact GPS position is never stored by these columns: it is used on
-- the device only, unless the customer explicitly keeps a GPS pin in
-- the delivery address they submit with an order.
ALTER TABLE locations ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION;
ALTER TABLE locations ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION;
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION;
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION;
-- Backfill well-known city centres only where admin has not set a pin.
UPDATE locations SET latitude=34.0151, longitude=71.5249 WHERE LOWER(name)='peshawar' AND latitude IS NULL AND longitude IS NULL;
UPDATE locations SET latitude=24.8608, longitude=67.0011 WHERE LOWER(name)='karachi' AND latitude IS NULL AND longitude IS NULL;
UPDATE locations SET latitude=33.7294, longitude=73.0931 WHERE LOWER(name)='islamabad' AND latitude IS NULL AND longitude IS NULL;
UPDATE locations SET latitude=31.5204, longitude=74.3587 WHERE LOWER(name)='lahore' AND latitude IS NULL AND longitude IS NULL;
UPDATE locations SET latitude=33.5651, longitude=73.0169 WHERE LOWER(name)='rawalpindi' AND latitude IS NULL AND longitude IS NULL;
UPDATE locations SET latitude=30.1575, longitude=71.5249 WHERE LOWER(name)='multan' AND latitude IS NULL AND longitude IS NULL;
UPDATE locations SET latitude=31.4504, longitude=73.1350 WHERE LOWER(name)='faisalabad' AND latitude IS NULL AND longitude IS NULL;
UPDATE locations SET latitude=32.1877, longitude=74.1945 WHERE LOWER(name)='gujranwala' AND latitude IS NULL AND longitude IS NULL;
UPDATE locations SET latitude=30.1798, longitude=66.9750 WHERE LOWER(name)='quetta' AND latitude IS NULL AND longitude IS NULL;
UPDATE locations SET latitude=25.3960, longitude=68.3578 WHERE LOWER(name)='hyderabad' AND latitude IS NULL AND longitude IS NULL;
-- Zaiqa AI v1 (v1.4.31): per-user opt-out + opted-in AI events.
-- Events hold only search/view/click signals for a signed-in customer
-- who keeps AI on. Exact GPS is never stored. Orders/reviews/saved
-- places remain the training source and are scoped by account.
ALTER TABLE users ADD COLUMN IF NOT EXISTS ai_enabled INTEGER DEFAULT 1;
CREATE TABLE IF NOT EXISTS ai_events (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL,
  event_type TEXT NOT NULL,
  vendor_id INTEGER,
  menu_item_id INTEGER,
  query TEXT,
  category TEXT,
  city TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_events_user_idx ON ai_events(user_id, id DESC);
CREATE INDEX IF NOT EXISTS ai_events_created_idx ON ai_events(created_at);
-- DB hardening: hot-path indexes only. No table/column changes, no data
-- touched, nothing dropped — safe on the live database and re-runnable
-- (the generator adds IF NOT EXISTS; DDL runs under the advisory lock in
-- lib/db.mjs on cold start). Every column referenced below was created
-- by an earlier migration (ALTERs all sort before this file), so index
-- creation can never hit a missing column on an old database.
-- Non-unique on purpose: a UNIQUE index could fail to build on existing
-- duplicate data and then fail every cold start. Uniqueness that the
-- app relies on (slug, email, token_hash, client_request_id, payment
-- reference) already exists from earlier migrations.

-- Public directory: filter/sort by status + city + category; expiry scan.
CREATE INDEX IF NOT EXISTS idx_vendors_status_city_cat ON vendors (status, city, category, id);
CREATE INDEX IF NOT EXISTS idx_vendors_city_status ON vendors (city, status);
CREATE INDEX IF NOT EXISTS idx_vendors_subscription_expiry ON vendors (subscription_expires_at);
CREATE INDEX IF NOT EXISTS idx_vendors_manager_status ON vendors (manager_id, status, id DESC);
-- Menu: per-vendor menu (available first) + cross-vendor dish search.
CREATE INDEX IF NOT EXISTS idx_menu_vendor_available ON menu_items (vendor_id, available, id);
CREATE INDEX IF NOT EXISTS idx_menu_available_vendor ON menu_items (available, vendor_id);
-- Orders: vendor queue, customer history, status board, date scans.
CREATE INDEX IF NOT EXISTS idx_orders_vendor_status ON order_intents (vendor_id, status, id DESC);
CREATE INDEX IF NOT EXISTS idx_orders_customer_status ON order_intents (customer_id, status, id DESC);
CREATE INDEX IF NOT EXISTS idx_orders_created ON order_intents (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_vendor_created ON order_intents (vendor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_customer_created ON order_intents (customer_id, created_at DESC);
-- Reviews: public per-vendor list, customer history, moderation queue.
CREATE INDEX IF NOT EXISTS idx_reviews_vendor_status_id ON reviews (vendor_id, status, id DESC);
CREATE INDEX IF NOT EXISTS idx_reviews_customer_id ON reviews (customer_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_reviews_status_id ON reviews (status, id DESC);
CREATE INDEX IF NOT EXISTS idx_review_flags_review_reporter ON review_flags (review_id, reporter_id);
-- Sessions: token_hash is already UNIQUE; expiry cleanup + per-user list.
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions (expires_at);
CREATE INDEX IF NOT EXISTS idx_sessions_user_expires ON sessions (user_id, expires_at);
-- AI events: per-user profile, per-vendor signals, city/category trends.
CREATE INDEX IF NOT EXISTS idx_ai_events_user_type ON ai_events (user_id, event_type, id DESC);
CREATE INDEX IF NOT EXISTS idx_ai_events_vendor ON ai_events (vendor_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_ai_events_city_cat_created ON ai_events (city, category, created_at DESC);
-- Accounts / admin lists.
CREATE INDEX IF NOT EXISTS idx_users_role_status ON users (role, status, id DESC);
CREATE INDEX IF NOT EXISTS idx_users_email_lower ON users (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_payments_status_id ON payments (status, id DESC);
CREATE INDEX IF NOT EXISTS idx_payments_vendor_id ON payments (vendor_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_certificates_vendor_status ON certificates (vendor_id, status, id DESC);
CREATE INDEX IF NOT EXISTS idx_update_requests_manager_status ON vendor_update_requests (manager_id, status, id DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications (user_id, is_read, id DESC);
CREATE INDEX IF NOT EXISTS idx_audit_actor_id ON audit_log (actor_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_audit_target ON audit_log (target_type, target_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_staff_vendor ON staff_assignments (vendor_id);
CREATE INDEX IF NOT EXISTS idx_reports_reporter ON listing_reports (reporter_id);
CREATE INDEX IF NOT EXISTS idx_gallery_vendor_status_id ON gallery_items (vendor_id, status, id DESC);
CREATE INDEX IF NOT EXISTS idx_plans_published_price ON plans (published, price_pkr);
CREATE INDEX IF NOT EXISTS idx_newsletter_token ON newsletter_subscribers (token_hash);
CREATE INDEX IF NOT EXISTS idx_newsletter_unsubscribe ON newsletter_subscribers (unsubscribe_token_hash);
CREATE INDEX IF NOT EXISTS idx_contact_email_created ON contact_messages (email, created_at DESC);
-- Throttle prune deletes by created_at alone (existing index leads with
-- kind/ip_hash, so the prune could not use it).
CREATE INDEX IF NOT EXISTS idx_throttle_created ON throttle_events (created_at);
-- admin verification required before plan purchase/approval/assignment.
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS certificate_number TEXT;
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS issuing_authority TEXT;
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS expires_at DATE;
CREATE INDEX IF NOT EXISTS idx_certificates_manager_vendor_status ON certificates (manager_id, vendor_id, status, id DESC);
-- v1.4.47 notifications flow: deep link to the exact item + review replies.
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS link TEXT;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS manager_reply TEXT;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS admin_reply TEXT;`;

export const SEED_SQL = `INSERT INTO plans (name,days,price_pkr,published) VALUES
  ('Basic',30,1500,1),('Premium',90,4500,1),('Featured',90,9000,1) ON CONFLICT DO NOTHING;
-- SAMPLE listings only: no phone, no halal claim, ordering disabled in code.
INSERT INTO vendors (name,slug,category,city,area,description,status,open,delivery_enabled,
  delivery_fee_pkr,min_order_pkr,delivery_time,approved_at,is_demo,payment_methods) VALUES
  ('SAMPLE — Chapli Kabab House','sample-chapli-kabab-house','Desi','Peshawar','Sample area',
   'Sample listing to show how Zaiqa looks. Not a real restaurant; ordering is off.',
   'approved',1,0,0,0,'',now(),1,'Cash on Delivery'),
  ('SAMPLE — Burns Road Nihari','sample-burns-road-nihari','Desi','Karachi','Sample area',
   'Sample listing to show how Zaiqa looks. Not a real restaurant; ordering is off.',
   'approved',1,0,0,0,'',now(),1,'Cash on Delivery') ON CONFLICT DO NOTHING;
INSERT INTO menu_items (vendor_id,name,description,price_pkr,category,available)
  SELECT id,'SAMPLE Chapli Kabab (plate)','Sample dish',450,'Desi',1 FROM vendors WHERE slug='sample-chapli-kabab-house'
  AND NOT EXISTS (SELECT 1 FROM menu_items WHERE name='SAMPLE Chapli Kabab (plate)') ON CONFLICT DO NOTHING;
INSERT INTO menu_items (vendor_id,name,description,price_pkr,category,available)
  SELECT id,'SAMPLE Beef Nihari','Sample dish',650,'Desi',1 FROM vendors WHERE slug='sample-burns-road-nihari'
  AND NOT EXISTS (SELECT 1 FROM menu_items WHERE name='SAMPLE Beef Nihari') ON CONFLICT DO NOTHING;
INSERT INTO vendor_hours (vendor_id,day_of_week,open_time,close_time,closed) VALUES
  ((SELECT id FROM vendors WHERE slug='sample-chapli-kabab-house'),0,'11:00','23:00',0),
  ((SELECT id FROM vendors WHERE slug='sample-chapli-kabab-house'),1,'11:00','23:00',0),
  ((SELECT id FROM vendors WHERE slug='sample-chapli-kabab-house'),2,'11:00','23:00',0),
  ((SELECT id FROM vendors WHERE slug='sample-chapli-kabab-house'),3,'11:00','23:00',0),
  ((SELECT id FROM vendors WHERE slug='sample-chapli-kabab-house'),4,'11:00','23:00',0),
  ((SELECT id FROM vendors WHERE slug='sample-chapli-kabab-house'),5,'11:00','23:00',0),
  ((SELECT id FROM vendors WHERE slug='sample-chapli-kabab-house'),6,'11:00','23:00',0),
  ((SELECT id FROM vendors WHERE slug='sample-burns-road-nihari'),0,'11:00','23:00',0),
  ((SELECT id FROM vendors WHERE slug='sample-burns-road-nihari'),1,'11:00','23:00',0),
  ((SELECT id FROM vendors WHERE slug='sample-burns-road-nihari'),2,'11:00','23:00',0),
  ((SELECT id FROM vendors WHERE slug='sample-burns-road-nihari'),3,'11:00','23:00',0),
  ((SELECT id FROM vendors WHERE slug='sample-burns-road-nihari'),4,'11:00','23:00',0),
  ((SELECT id FROM vendors WHERE slug='sample-burns-road-nihari'),5,'11:00','23:00',0),
  ((SELECT id FROM vendors WHERE slug='sample-burns-road-nihari'),6,'11:00','23:00',0) ON CONFLICT DO NOTHING;
-- Gallery/review photos are private until approved: new uploads get
-- visibility 'pending' at insert (lib/core.mjs), approval flips them
-- public and rejection flips them back to pending/private, which also
-- covers rows uploaded before this release once they are decided.

-- v1.4.20 P2 fixes. ALTERs first, indexes after.
-- Newsletter double opt-in: pending until the emailed token confirms;

-- v1.4.44 authentic food certificate required with manager registration;`;
