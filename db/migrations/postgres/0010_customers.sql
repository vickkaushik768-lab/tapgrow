-- Postgres mirror of db/migrations/sqlite/0009_customers.sql.
--
-- This is the table pair that becomes the shared customer dataset: TapGrow writes captures here
-- and the separate admin app reads them. It is written but NOT EXECUTED, because this build has
-- no database credentials. See docs/CUSTOMER_CAPTURE.md for what switching over takes.
--
-- RLS is enabled with no policies, which denies every role except the owner and the service role.
-- That is deliberate for an admin-only product: the browser never talks to PostgREST directly,
-- every read and write goes through a server holding the service role key.
--
-- scan_id is UUID here while it is TEXT in SQLite. The capture route only stores a value that
-- parses as a UUID, so both agree; the click-event route sanitises the same way for the same reason.

CREATE TABLE IF NOT EXISTS customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  phone_e164 TEXT NOT NULL,
  phone_raw TEXT NOT NULL DEFAULT '',
  birth_month INTEGER CHECK (birth_month BETWEEN 1 AND 12),
  birth_day INTEGER CHECK (birth_day BETWEEN 1 AND 31),
  source TEXT NOT NULL DEFAULT 'qr_page',
  landing_slug TEXT,
  scan_id UUID,
  whatsapp_marketing_consent BOOLEAN NOT NULL DEFAULT false,
  sms_marketing_consent BOOLEAN NOT NULL DEFAULT false,
  marketing_eligible BOOLEAN NOT NULL DEFAULT false,
  phone_verified_at TIMESTAMPTZ,
  unsubscribed_at TIMESTAMPTZ,
  capture_count INTEGER NOT NULL DEFAULT 1,
  last_capture_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, phone_e164)
);

CREATE INDEX IF NOT EXISTS idx_customers_business ON customers(business_id, created_at);
CREATE INDEX IF NOT EXISTS idx_customers_eligible ON customers(business_id, marketing_eligible);
CREATE INDEX IF NOT EXISTS idx_customers_birthday ON customers(business_id, birth_month, birth_day);

CREATE TABLE IF NOT EXISTS customer_consents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('whatsapp','sms')),
  granted BOOLEAN NOT NULL,
  policy_version TEXT NOT NULL,
  policy_text TEXT NOT NULL,
  notice_text TEXT NOT NULL DEFAULT '',
  policy_hash TEXT NOT NULL,
  source TEXT NOT NULL,
  ip_hash TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_customer_consents_customer ON customer_consents(customer_id, created_at);
CREATE INDEX IF NOT EXISTS idx_customer_consents_business ON customer_consents(business_id, channel, granted);

CREATE TABLE IF NOT EXISTS customer_withdrawals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  phone_e164 TEXT NOT NULL,
  notice_version TEXT NOT NULL,
  notice_text TEXT NOT NULL,
  notice_hash TEXT NOT NULL,
  source TEXT NOT NULL,
  ip_hash TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  honoured_at TIMESTAMPTZ,
  honoured_by TEXT,
  honoured_note TEXT
);

CREATE INDEX IF NOT EXISTS idx_customer_withdrawals_business ON customer_withdrawals(business_id, created_at);
CREATE INDEX IF NOT EXISTS idx_customer_withdrawals_customer ON customer_withdrawals(customer_id, created_at);

ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_withdrawals ENABLE ROW LEVEL SECURITY;
