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
