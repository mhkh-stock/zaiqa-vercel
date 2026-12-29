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
