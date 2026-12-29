-- v1.3.4 one-time admin bootstrap marker. Setup token itself lives only
-- in ADMIN_SETUP_TOKEN env and is never stored; this row disables setup.
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY, value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
