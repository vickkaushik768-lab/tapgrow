-- Postgres mirror of db/migrations/sqlite/0012_capture_offers.sql. Written, not executed.

ALTER TABLE businesses ADD COLUMN IF NOT EXISTS capture_offer_enabled BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE businesses ADD COLUMN IF NOT EXISTS capture_offer_percent INTEGER CHECK (capture_offer_percent BETWEEN 5 AND 90);

ALTER TABLE customers ADD COLUMN IF NOT EXISTS offer_code TEXT;

ALTER TABLE customers ADD COLUMN IF NOT EXISTS offer_percent INTEGER;

CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_offer_code ON customers(business_id, offer_code) WHERE offer_code IS NOT NULL;

ALTER TABLE customer_consents ADD COLUMN IF NOT EXISTS offer_text TEXT NOT NULL DEFAULT '';

ALTER TABLE customer_consents ADD COLUMN IF NOT EXISTS offer_percent INTEGER;
