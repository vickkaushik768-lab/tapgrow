-- Postgres mirror of db/migrations/sqlite/0022_campaigns.sql. Written, not executed.
--
-- Campaigns, as drafts. Nothing here sends.
--
-- Four kinds, because they are the four the operator actually runs: a festival greeting, a birthday
-- greeting, a win-back for someone who has not been seen in a while, and a loyalty thank-you. A
-- campaign belongs to one business, targets an audience built from that business's captured customers
-- with consent respected channel by channel, and carries the message with the variables the data can
-- actually fill.
--
-- status: draft. There is no sending state in this phase, on purpose: a business that is not
-- connected to the WhatsApp Business Platform cannot send, and a queue that pretends otherwise would
-- be the exact lie this build is trying to avoid.
CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  occasion TEXT,
  body TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'whatsapp',
  status TEXT NOT NULL DEFAULT 'draft',
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_campaigns_business ON campaigns(business_id, created_at);
