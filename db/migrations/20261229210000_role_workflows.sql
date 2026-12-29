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
