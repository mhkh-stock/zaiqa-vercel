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
