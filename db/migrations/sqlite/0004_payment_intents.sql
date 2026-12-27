-- Records the UPI ID each intent and payment actually used, so history stays truthful
-- when the receiving VPA is changed later.
ALTER TABLE payments ADD COLUMN upi_vpa TEXT;

CREATE TABLE IF NOT EXISTS payment_intents (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  profile_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  provider TEXT NOT NULL DEFAULT 'upi',
  amount_paise INTEGER NOT NULL,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  upi_vpa TEXT NOT NULL,
  txn_ref TEXT NOT NULL UNIQUE,
  note TEXT NOT NULL,
  uri TEXT NOT NULL,
  created_at TEXT NOT NULL,
  consumed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_payment_intents_business ON payment_intents(business_id, created_at);
