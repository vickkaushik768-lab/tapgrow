import { addMonths, nowIso, uuid } from '../lib/ids';
import type { Db } from '../db';

/**
 * Referral and reward programme. A business earns one free month when a business it referred
 * pays for its first month. Rewards are account credits only: no cash, no payout, and nothing
 * here touches Google reviews.
 */

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomCode(db: Db): string {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    let body = '';
    for (let i = 0; i < 6; i += 1) body += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
    const code = `TG${body}`;
    if (!db.get('SELECT id FROM referral_codes WHERE code = ?', [code])) return code;
  }
  throw new Error('Could not allocate a referral code.');
}

/** The business's own code, created the first time it is asked for. */
export function codeFor(db: Db, businessId: string): string {
  const existing = db.get('SELECT code FROM referral_codes WHERE business_id = ?', [businessId]);
  if (existing) return existing.code as string;
  const code = randomCode(db);
  db.run('INSERT INTO referral_codes (id, business_id, code, created_at) VALUES (?,?,?,?)', [uuid(), businessId, code, nowIso()]);
  return code;
}

export function referralLink(db: Db, businessId: string): string {
  const code = codeFor(db, businessId);
  return `/register?ref=${code}`;
}

/** Records that a new business signed up with someone's code. Ignored if the code is unknown or its own. */
export function attachReferral(db: Db, referredBusinessId: string, rawCode: string | null | undefined, email?: string | null): void {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) return;
  const owner = db.get('SELECT business_id FROM referral_codes WHERE code = ?', [code]);
  if (!owner) return;
  if (owner.business_id === referredBusinessId) return;
  const referrer = db.get('SELECT referrals_enabled, owner_id FROM businesses WHERE id = ?', [owner.business_id]);
  if (referrer && Number(referrer.referrals_enabled) === 0) return;
  if (referrer && email) {
    const referrerEmail = db.get('SELECT email FROM profiles WHERE id = ?', [referrer.owner_id]);
    if (referrerEmail && String(referrerEmail.email).toLowerCase() === email.toLowerCase()) return;
  }
  const already = db.get('SELECT id FROM referrals WHERE referred_business_id = ?', [referredBusinessId]);
  if (already) return;
  db.run(
    'INSERT INTO referrals (id, code, referrer_business_id, referred_business_id, referred_email, status, reward_months, created_at) VALUES (?,?,?,?,?,?,?,?)',
    [uuid(), code, owner.business_id, referredBusinessId, email ?? null, 'signed_up', 1, nowIso()],
  );
}

/**
 * Called when a payment is verified. If this business was referred and this is its first paid
 * month, the referrer gets one credit month. Safe to call more than once.
 */
export function rewardReferrer(db: Db, referredBusinessId: string): void {
  const referral = db.get(
    "SELECT * FROM referrals WHERE referred_business_id = ? AND status = 'signed_up'",
    [referredBusinessId],
  );
  if (!referral) return;
  const now = nowIso();
  db.run(
    "INSERT INTO reward_credits (id, business_id, months, reason, referral_id, status, created_at) VALUES (?,?,?,?,?,'pending',?)",
    [uuid(), referral.referrer_business_id, Number(referral.reward_months) || 1, 'Referred business paid its first month', referral.id, now],
  );
  db.run("UPDATE referrals SET status = 'rewarded', converted_at = ? WHERE id = ?", [now, referral.id]);
}

export interface ReferralSummary {
  code: string;
  link: string;
  invited: { referredBusinessId: string | null; status: string; createdAt: string }[];
  creditsAvailable: number;
  creditsApplied: number;
  monthsEarned: number;
  pendingApproval: number;
}

export function summary(db: Db, businessId: string): ReferralSummary {
  const code = codeFor(db, businessId);
  const invited = db.all(
    'SELECT referred_business_id, status, created_at FROM referrals WHERE referrer_business_id = ? ORDER BY created_at DESC',
    [businessId],
  );
  const credits = db.all('SELECT months, applied_at, status FROM reward_credits WHERE business_id = ?', [businessId]);
  const open = credits.filter((c) => !c.applied_at && c.status === 'approved');
  return {
    code,
    link: referralLink(db, businessId),
    invited: invited.map((r) => ({ referredBusinessId: r.referred_business_id as string | null, status: r.status as string, createdAt: r.created_at as string })),
    creditsAvailable: open.reduce((sum, c) => sum + (Number(c.months) || 0), 0),
    creditsApplied: credits.filter((c) => c.applied_at).reduce((sum, c) => sum + (Number(c.months) || 0), 0),
    monthsEarned: credits.reduce((sum, c) => sum + (Number(c.months) || 0), 0),
    pendingApproval: credits.filter((c) => !c.applied_at && c.status === 'pending').reduce((sum, c) => sum + (Number(c.months) || 0), 0),
  };
}

/** Turns one credit into an extra month on the subscription or trial. */
export function applyCredit(db: Db, businessId: string): { monthsAdded: number } {
  const credit = db.get(
    "SELECT * FROM reward_credits WHERE business_id = ? AND applied_at IS NULL AND status = 'approved' ORDER BY created_at LIMIT 1",
    [businessId],
  );
  if (!credit) return { monthsAdded: 0 };
  const sub = db.get('SELECT * FROM subscriptions WHERE business_id = ?', [businessId]);
  const now = nowIso();
  if (!sub) return { monthsAdded: 0 };
  const months = Number(credit.months) || 1;
  if (sub.status === 'trialing' && sub.trial_ends_at && new Date(sub.trial_ends_at as string).getTime() > Date.now()) {
    db.run('UPDATE subscriptions SET trial_ends_at = ?, updated_at = ? WHERE id = ?', [addMonths(sub.trial_ends_at as string, months), now, sub.id]);
  } else {
    const base = sub.current_period_end && new Date(sub.current_period_end as string).getTime() > Date.now()
      ? (sub.current_period_end as string)
      : now;
    db.run(
      "UPDATE subscriptions SET status = 'active', current_period_start = ?, current_period_end = ?, updated_at = ? WHERE id = ?",
      [base, addMonths(base, months), now, sub.id],
    );
  }
  db.run('UPDATE reward_credits SET applied_at = ? WHERE id = ?', [now, credit.id]);
  return { monthsAdded: months };
}

/** Records a visit to a referral link, once per visitor per day. Unknown codes are ignored. */
export function recordReferralVisit(db: Db, rawCode: string, hash: string): boolean {
  const code = rawCode.trim().toUpperCase();
  const owner = db.get('SELECT business_id FROM referral_codes WHERE code = ?', [code]);
  if (!owner) return false;
  const dayStart = new Date();
  dayStart.setUTCHours(0, 0, 0, 0);
  const seen = db.get('SELECT id FROM referral_visits WHERE code = ? AND visitor_hash = ? AND occurred_at >= ?', [
    code, hash, dayStart.toISOString(),
  ]);
  if (seen) return false;
  db.run('INSERT INTO referral_visits (id, code, business_id, occurred_at, visitor_hash) VALUES (?,?,?,?,?)', [
    uuid(), code, owner.business_id as string, nowIso(), hash,
  ]);
  return true;
}

export interface ReferralTraffic {
  visits: number;
  uniqueVisitors: number;
  signups: number;
  successful: number;
  pendingRewards: number;
  monthsEarned: number;
  conversionRate: number | null;
}

/** Referral numbers for one business, every one counted from stored rows. */
export function traffic(db: Db, businessId: string): ReferralTraffic {
  const codeRow = db.get('SELECT code FROM referral_codes WHERE business_id = ?', [businessId]);
  const code = codeRow?.code as string | undefined;
  const visits = code ? Number(db.get('SELECT COUNT(*) AS c FROM referral_visits WHERE code = ?', [code])?.c ?? 0) : 0;
  const uniqueVisitors = code
    ? Number(db.get('SELECT COUNT(DISTINCT visitor_hash) AS c FROM referral_visits WHERE code = ?', [code])?.c ?? 0)
    : 0;
  const signups = Number(db.get('SELECT COUNT(*) AS c FROM referrals WHERE referrer_business_id = ?', [businessId])?.c ?? 0);
  const successful = Number(
    db.get("SELECT COUNT(*) AS c FROM referrals WHERE referrer_business_id = ? AND status = 'rewarded'", [businessId])?.c ?? 0,
  );
  const credits = db.all('SELECT months, applied_at FROM reward_credits WHERE business_id = ?', [businessId]);
  const pendingRewards = credits.filter((c) => !c.applied_at).reduce((sum, c) => sum + (Number(c.months) || 0), 0);
  const monthsEarned = credits.reduce((sum, c) => sum + (Number(c.months) || 0), 0);
  return {
    visits, uniqueVisitors, signups, successful, pendingRewards, monthsEarned,
    conversionRate: visits ? Math.round((signups / visits) * 1000) / 10 : null,
  };
}
