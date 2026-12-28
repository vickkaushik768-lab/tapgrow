-- Postgres mirror of db/migrations/sqlite/0023_message_wallet_and_queue.sql. Written, not executed.
--
-- The message balance and the queue, per business. Nothing here sends.
--
-- A wallet counts messages, not rupees: what an owner buys is a number of messages at the price the
-- platform charges today, and a price that changes later must not rewrite what was already bought.
-- The queue is the record of every intended send and what happened to it, so a campaign can be
-- examined before a single message leaves: queued, or blocked with the reason it cannot go (the
-- business is not connected, there is no balance, the person is no longer reachable).
CREATE TABLE IF NOT EXISTS whatsapp_wallets (
  business_id TEXT PRIMARY KEY,
  balance INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS whatsapp_wallet_entries (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  delta INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  reason TEXT NOT NULL,
  campaign_id TEXT,
  actor_email TEXT,
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_wallet_entries_business ON whatsapp_wallet_entries(business_id, created_at);
CREATE TABLE IF NOT EXISTS whatsapp_queue (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  campaign_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  phone TEXT NOT NULL,
  rendered TEXT NOT NULL,
  status TEXT NOT NULL,
  reason TEXT,
  cost_paise INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_queue_campaign ON whatsapp_queue(campaign_id, status);
