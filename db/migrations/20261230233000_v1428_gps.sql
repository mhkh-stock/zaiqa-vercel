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
