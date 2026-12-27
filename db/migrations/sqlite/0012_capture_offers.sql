-- A capture offer: the reason a customer leaves a number, set by the business owner.
--
-- The offer lives on the business, and the offer that was live at signup is copied onto the
-- customer and onto each consent evidence row, so changing the percent later never rewrites what an
-- earlier customer was promised.

ALTER TABLE businesses ADD COLUMN capture_offer_enabled INTEGER NOT NULL DEFAULT 0;

ALTER TABLE businesses ADD COLUMN capture_offer_percent INTEGER;

ALTER TABLE customers ADD COLUMN offer_code TEXT;

ALTER TABLE customers ADD COLUMN offer_percent INTEGER;

CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_offer_code ON customers(business_id, offer_code) WHERE offer_code IS NOT NULL;

ALTER TABLE customer_consents ADD COLUMN offer_text TEXT NOT NULL DEFAULT '';

ALTER TABLE customer_consents ADD COLUMN offer_percent INTEGER;
