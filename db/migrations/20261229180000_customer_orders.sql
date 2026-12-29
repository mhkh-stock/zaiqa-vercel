ALTER TABLE order_intents ADD COLUMN IF NOT EXISTS customer_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_order_intents_customer ON order_intents (customer_id, id DESC);
