-- Postgres mirror of db/migrations/sqlite/0025_queue_manual_send.sql. Written, not executed.
--
-- The queue is sent by hand until two cafes have paid, so it records what the operator did.
ALTER TABLE whatsapp_queue ADD COLUMN IF NOT EXISTS marked_sent_at TEXT;
ALTER TABLE whatsapp_queue ADD COLUMN IF NOT EXISTS marked_sent_by TEXT;
