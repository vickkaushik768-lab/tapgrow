-- A code is a ticket now, not a badge: it is issued once, it expires, and it is redeemed once.
--
-- Before this, a code was minted per customer and never died, so the same number could be shown at
-- the counter every week for a year, and a code forwarded to a friend worked for whoever held it.
-- The ticket fields live on the customer row because a code belongs to one number at one business;
-- offer_reset_at is what lets an owner wipe the ticket and start the offer again next month.
ALTER TABLE businesses ADD COLUMN capture_offer_expiry_days INTEGER NOT NULL DEFAULT 7;
ALTER TABLE customers ADD COLUMN offer_issued_at TEXT;
ALTER TABLE customers ADD COLUMN offer_expires_at TEXT;
ALTER TABLE customers ADD COLUMN offer_redeemed_at TEXT;
ALTER TABLE customers ADD COLUMN offer_reset_at TEXT;
