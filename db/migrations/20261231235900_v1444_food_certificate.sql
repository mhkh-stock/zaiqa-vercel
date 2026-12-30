-- v1.4.44 authentic food certificate required with manager registration;
-- admin verification required before plan purchase/approval/assignment.
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS certificate_number TEXT;
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS issuing_authority TEXT;
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS expires_at DATE;
CREATE INDEX IF NOT EXISTS idx_certificates_manager_vendor_status ON certificates (manager_id, vendor_id, status, id DESC);
