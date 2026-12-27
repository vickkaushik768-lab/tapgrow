-- Admin controls for the referral programme: verification, reward approval, fraud flags, and a per-business switch.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS referrals_enabled BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE referrals ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
ALTER TABLE referrals ADD COLUMN IF NOT EXISTS flagged_reason TEXT;
ALTER TABLE reward_credits ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE reward_credits ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;
ALTER TABLE reward_credits ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES profiles(id);
