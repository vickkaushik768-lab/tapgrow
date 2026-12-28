-- Postgres mirror of db/migrations/sqlite/0026_queue_reply_and_stop.sql. Written, not executed.
ALTER TABLE whatsapp_queue ADD COLUMN IF NOT EXISTS reply_note TEXT;
ALTER TABLE whatsapp_queue ADD COLUMN IF NOT EXISTS replied_at TEXT;
