-- Postgres mirror of db/migrations/sqlite/0021_whatsapp_connections.sql. Written, not executed.
--
-- One WhatsApp connection per business.
--
-- The bot sends from the business's own WhatsApp number, so a business that has not connected one
-- cannot send at all. That state has to live somewhere the admin can see and act on: a record per
-- business with the number, where the connection stands, whether Meta has approved the message
-- templates, and when any of it last changed. Nothing sends in this phase.
--
-- status: not_connected | pending | connected | failed
-- template_status: none | submitted | approved | rejected
CREATE TABLE IF NOT EXISTS whatsapp_connections (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL UNIQUE,
  number TEXT,
  display_name TEXT,
  waba_id TEXT,
  phone_number_id TEXT,
  status TEXT NOT NULL DEFAULT 'not_connected',
  template_status TEXT NOT NULL DEFAULT 'none',
  last_error TEXT,
  note TEXT,
  connected_at TEXT,
  status_changed_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_whatsapp_connections_status ON whatsapp_connections (status);
