-- v1.4.20 P2 fixes. ALTERs first, indexes after.
-- Newsletter double opt-in: pending until the emailed token confirms;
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
