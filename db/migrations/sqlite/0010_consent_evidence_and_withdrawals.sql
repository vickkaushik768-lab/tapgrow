-- Adds what the first customers migration could not: the optional notice stored beside each consent
-- row, and the record of anyone who asked to be removed.
--
-- This is a separate migration on purpose. 0009_customers.sql has already run somewhere, and the
-- runner records applied filenames and skips them, so editing it in place would leave that database
-- without these columns while the code inserts into them. ALTER TABLE ADD COLUMN is additive and
-- safe to run on a live SQLite file.

ALTER TABLE customer_consents ADD COLUMN notice_text TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS customer_withdrawals (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  customer_id TEXT REFERENCES customers(id) ON DELETE SET NULL,
  phone_e164 TEXT NOT NULL,
  notice_version TEXT NOT NULL,
  notice_text TEXT NOT NULL,
  notice_hash TEXT NOT NULL,
  source TEXT NOT NULL,
  ip_hash TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL,
  honoured_at TEXT,
  honoured_by TEXT,
  honoured_note TEXT
);

CREATE INDEX IF NOT EXISTS idx_customer_withdrawals_business ON customer_withdrawals(business_id, created_at);
CREATE INDEX IF NOT EXISTS idx_customer_withdrawals_customer ON customer_withdrawals(customer_id, created_at);
CREATE INDEX IF NOT EXISTS idx_customer_withdrawals_phone ON customer_withdrawals(phone_e164, created_at);
