-- Customers captured from a business's public QR page.
--
-- Two rules this schema exists to enforce:
--   1. A captured number is NOT marketing-eligible by default. The per-channel consent columns
--      are set only from a checkbox the customer ticked, and marketing_eligible is derived from
--      them, never assumed.
--   2. Consent evidence is immutable. customer_consents keeps one row per channel per capture,
--      holding the exact wording, its version and a hash of the text. Changing the wording later
--      adds a new version; it never rewrites what an earlier customer agreed to.
--
-- Birthdays are stored as day + month only. There is no year, so there is no age to leak and no
-- fake year to invent for customers who would rather not give one.

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  phone_e164 TEXT NOT NULL,
  phone_raw TEXT NOT NULL DEFAULT '',
  birth_month INTEGER,
  birth_day INTEGER,
  source TEXT NOT NULL DEFAULT 'qr_page',
  landing_slug TEXT,
  scan_id TEXT,
  whatsapp_marketing_consent INTEGER NOT NULL DEFAULT 0,
  sms_marketing_consent INTEGER NOT NULL DEFAULT 0,
  marketing_eligible INTEGER NOT NULL DEFAULT 0,
  phone_verified_at TEXT,
  unsubscribed_at TEXT,
  capture_count INTEGER NOT NULL DEFAULT 1,
  last_capture_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (business_id, phone_e164)
);

CREATE INDEX IF NOT EXISTS idx_customers_business ON customers(business_id, created_at);
CREATE INDEX IF NOT EXISTS idx_customers_eligible ON customers(business_id, marketing_eligible);
CREATE INDEX IF NOT EXISTS idx_customers_birthday ON customers(business_id, birth_month, birth_day);

CREATE TABLE IF NOT EXISTS customer_consents (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('whatsapp','sms')),
  granted INTEGER NOT NULL,
  policy_version TEXT NOT NULL,
  policy_text TEXT NOT NULL,
  policy_hash TEXT NOT NULL,
  source TEXT NOT NULL,
  ip_hash TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_customer_consents_customer ON customer_consents(customer_id, created_at);
CREATE INDEX IF NOT EXISTS idx_customer_consents_business ON customer_consents(business_id, channel, granted);
