-- Postgres mirror of db/migrations/sqlite/0015_offer_tickets.sql. Written, not executed.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS capture_offer_expiry_days INTEGER NOT NULL DEFAULT 7;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS offer_issued_at TEXT;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS offer_expires_at TEXT;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS offer_redeemed_at TEXT;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS offer_reset_at TEXT;
