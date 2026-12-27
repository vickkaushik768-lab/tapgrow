-- Privacy-compliant uniqueness and referral traffic. No IP address or raw user agent is ever stored.
ALTER TABLE scan_events ADD COLUMN visitor_hash TEXT;
ALTER TABLE scan_events ADD COLUMN referred_by TEXT;

CREATE TABLE IF NOT EXISTS referral_visits (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  business_id TEXT,
  occurred_at TEXT NOT NULL,
  visitor_hash TEXT
);
CREATE INDEX IF NOT EXISTS idx_referral_visits_code ON referral_visits(code);
CREATE INDEX IF NOT EXISTS idx_referral_visits_time ON referral_visits(occurred_at);
