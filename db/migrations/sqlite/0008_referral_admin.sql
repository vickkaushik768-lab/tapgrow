-- Admin controls for the referral programme: verification, reward approval, fraud flags, and a per-business switch.
ALTER TABLE businesses ADD COLUMN referrals_enabled INTEGER NOT NULL DEFAULT 1;
ALTER TABLE referrals ADD COLUMN verified_at TEXT;
ALTER TABLE referrals ADD COLUMN flagged_reason TEXT;
ALTER TABLE reward_credits ADD COLUMN status TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE reward_credits ADD COLUMN approved_at TEXT;
ALTER TABLE reward_credits ADD COLUMN approved_by TEXT;
