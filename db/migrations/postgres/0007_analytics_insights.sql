-- Privacy-compliant uniqueness and referral traffic. No IP address or raw user agent is ever stored.
ALTER TABLE scan_events ADD COLUMN IF NOT EXISTS visitor_hash TEXT;
ALTER TABLE scan_events ADD COLUMN IF NOT EXISTS referred_by TEXT;

CREATE TABLE IF NOT EXISTS referral_visits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL,
  business_id UUID,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  visitor_hash TEXT
);
CREATE INDEX IF NOT EXISTS idx_referral_visits_code ON referral_visits(code);
CREATE INDEX IF NOT EXISTS idx_referral_visits_time ON referral_visits(occurred_at);
