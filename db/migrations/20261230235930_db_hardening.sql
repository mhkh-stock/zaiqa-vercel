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
