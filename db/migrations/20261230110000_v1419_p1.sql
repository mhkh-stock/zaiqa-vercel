-- v1.4.19 P1 fixes. ALTERs first, indexes after (never index a column
-- that does not exist yet on the live DB). UPDATEs are idempotent and
-- run with the DDL on every cold start (see scripts/gen-schema-sql.mjs).
-- Plan clock pause: paid/assigned days for a not-yet-approved vendor are
-- banked here and only start counting on admin approval.
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS subscription_pending_days INTEGER NOT NULL DEFAULT 0;
-- Invited manager/staff accounts must activate via the setup-code form
-- (set their own password); the plain verify form must not create a
-- session for them. Backfill only accounts created before this release:
-- newer invited accounts are flagged at insert, and newer self-registered
-- managers must stay on the normal verify path.
ALTER TABLE users ADD COLUMN IF NOT EXISTS setup_pending INTEGER NOT NULL DEFAULT 0;
UPDATE users SET setup_pending=1 WHERE verified=0 AND role IN ('manager','staff')
  AND created_at < '2026-12-30T06:00:00Z';
-- Order idempotency: one recorded order per client request id (scoped
-- hash of vendor + phone + client id, computed in lib/core.mjs).
ALTER TABLE order_intents ADD COLUMN IF NOT EXISTS client_request_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_order_intents_client_request
  ON order_intents (client_request_id) WHERE client_request_id IS NOT NULL;
-- Gallery/review photos are private until approved: new uploads get
-- visibility 'pending' at insert (lib/core.mjs), approval flips them
-- public and rejection flips them back to pending/private, which also
-- covers rows uploaded before this release once they are decided.
