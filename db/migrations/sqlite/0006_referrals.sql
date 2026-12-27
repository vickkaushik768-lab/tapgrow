-- Referral and reward programme. Credits only, never cash, and completely separate from Google reviews.
CREATE TABLE IF NOT EXISTS referral_codes (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL UNIQUE REFERENCES businesses(id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS referrals (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  referrer_business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  referred_business_id TEXT REFERENCES businesses(id) ON DELETE SET NULL,
  referred_email TEXT,
  status TEXT NOT NULL DEFAULT 'signed_up',
  reward_months INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  converted_at TEXT
);

CREATE TABLE IF NOT EXISTS reward_credits (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  months INTEGER NOT NULL,
  reason TEXT NOT NULL,
  referral_id TEXT REFERENCES referrals(id) ON DELETE SET NULL,
  applied_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_referrals_referrer ON referrals(referrer_business_id);
CREATE INDEX IF NOT EXISTS idx_reward_credits_business ON reward_credits(business_id);
