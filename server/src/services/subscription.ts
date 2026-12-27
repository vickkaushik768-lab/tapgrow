import { addDays, addMonths, nowIso, uuid } from '../lib/ids';
import { badRequest, conflict, notFound } from '../lib/errors';
import { audit } from '../lib/audit';
import type { Db } from '../db';
import { rewardReferrer } from './referral';

export const PLAN_CODE = 'tapgrow_standard';

export interface Plan {
  id: string;
  code: string;
  name: string;
  amount_paise: number;
  interval_months: number;
  trial_days: number;
}

export function getPlan(db: Db): Plan {
  const plan = db.get('SELECT * FROM plans WHERE code = ? AND active = 1', [PLAN_CODE]);
  if (!plan) throw notFound('The TapGrow plan is not configured.');
  return plan as Plan;
}

export interface SubscriptionRow {
  id: string;
  business_id: string;
  plan_id: string;
  status: 'none' | 'trialing' | 'active' | 'past_due' | 'expired' | 'canceled';
  trial_started_at: string | null;
  trial_ends_at: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
  canceled_at: string | null;
  created_at: string;
  updated_at: string;
}

export function getSubscription(db: Db, businessId: string): SubscriptionRow | null {
  return (db.get('SELECT * FROM subscriptions WHERE business_id = ?', [businessId]) as SubscriptionRow) ?? null;
}

export interface Entitlement {
  status: SubscriptionRow['status'];
  entitled: boolean;
  inTrial: boolean;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  daysLeft: number | null;
  trialUsed: boolean;
  reason: string;
}

function daysBetween(fromIso: string, toIso: string): number {
  return Math.max(0, Math.ceil((new Date(toIso).getTime() - new Date(fromIso).getTime()) / 86_400_000));
}

/**
 * Derived, persisted subscription state. A trial expires by the clock and a paid period exists
 * only once an administrator has verified a payment. Nothing here trusts the client.
 */
export function refreshEntitlement(db: Db, businessId: string): Entitlement {
  const sub = getSubscription(db, businessId);
  const now = nowIso();
  if (!sub || sub.status === 'none') {
    return {
      status: 'none', entitled: false, inTrial: false, trialStartedAt: null, trialEndsAt: null,
      currentPeriodEnd: null, daysLeft: null, trialUsed: Boolean(sub?.trial_started_at),
      reason: 'No trial or subscription has been started for this business.',
    };
  }
  let status = sub.status;
  if (status === 'trialing' && sub.trial_ends_at && new Date(sub.trial_ends_at).getTime() <= Date.now()) status = 'expired';
  if ((status === 'active' || status === 'past_due') && sub.current_period_end && new Date(sub.current_period_end).getTime() <= Date.now()) status = 'expired';
  if (status !== sub.status) {
    db.run('UPDATE subscriptions SET status = ?, updated_at = ? WHERE id = ?', [status, now, sub.id]);
  }
  const inTrial = status === 'trialing';
  const active = status === 'active';
  const entitled = inTrial || active;
  const daysLeft =
    inTrial && sub.trial_ends_at ? daysBetween(now, sub.trial_ends_at)
    : active && sub.current_period_end ? daysBetween(now, sub.current_period_end)
    : null;
  return {
    status, entitled, inTrial,
    trialStartedAt: sub.trial_started_at,
    trialEndsAt: sub.trial_ends_at,
    currentPeriodEnd: sub.current_period_end,
    daysLeft,
    trialUsed: Boolean(sub.trial_started_at),
    reason: entitled
      ? inTrial
        ? `Free trial - ${daysLeft} day(s) left.`
        : `Subscription active until ${sub.current_period_end?.slice(0, 10)}.`
      : status === 'canceled'
        ? 'Subscription cancelled.'
        : 'Trial or paid period has ended. Renew to unlock the dashboard.',
  };
}

export function startTrial(db: Db, businessId: string, actorId: string, actorEmail: string) {
  const plan = getPlan(db);
  const existing = getSubscription(db, businessId);
  if (existing?.trial_started_at) {
    throw conflict('This business has already used its 7-day free trial.');
  }
  const now = nowIso();
  const trialEnd = addDays(now, plan.trial_days);
  if (!existing) {
    db.run(
      `INSERT INTO subscriptions (id, business_id, plan_id, status, trial_started_at, trial_ends_at, created_at, updated_at)
       VALUES (?, ?, ?, 'trialing', ?, ?, ?, ?)`,
      [uuid(), businessId, plan.id, now, trialEnd, now, now],
    );
  } else {
    db.run(
      `UPDATE subscriptions SET status = 'trialing', trial_started_at = ?, trial_ends_at = ?, plan_id = ?, updated_at = ? WHERE id = ?`,
      [now, trialEnd, plan.id, now, existing.id],
    );
  }
  audit(db, {
    actorId, actorEmail, action: 'subscription.trial_started', entityType: 'business', entityId: businessId,
    businessId, metadata: { trialEndsAt: trialEnd, trialDays: plan.trial_days },
  });
  return refreshEntitlement(db, businessId);
}

/** The period a new payment covers: the next unpaid month, or from trial end. */
export function nextPeriod(db: Db, businessId: string): { start: string; end: string; amountPaise: number } {
  const plan = getPlan(db);
  const sub = getSubscription(db, businessId);
  let start = nowIso();
  if (sub?.current_period_end && new Date(sub.current_period_end).getTime() > Date.now()) start = sub.current_period_end;
  else if (sub?.status === 'trialing' && sub.trial_ends_at && new Date(sub.trial_ends_at).getTime() > Date.now()) start = sub.trial_ends_at;
  return { start, end: addMonths(start, plan.interval_months), amountPaise: plan.amount_paise };
}

export function submitPayment(
  db: Db,
  input: {
    businessId: string;
    actorId: string;
    actorEmail: string;
    upiReference: string;
    upiVpa: string;
    intentId?: string | null;
    note?: string | null;
  },
) {
  const plan = getPlan(db);
  const sub = getSubscription(db, input.businessId);
  const now = nowIso();

  let period = nextPeriod(db, input.businessId);
  let amountPaise = plan.amount_paise;
  let txnRef: string | null = null;
  let upiVpa = input.upiVpa;

  if (input.intentId) {
    const intent = db.get('SELECT * FROM payment_intents WHERE id = ? AND business_id = ?', [input.intentId, input.businessId]);
    if (!intent) throw notFound('Payment intent not found for this business.');
    if (intent.consumed_at) throw conflict('That payment intent has already been used for a submission.');
    period = { start: intent.period_start as string, end: intent.period_end as string, amountPaise: Number(intent.amount_paise) };
    amountPaise = Number(intent.amount_paise);
    txnRef = intent.txn_ref as string;
    upiVpa = intent.upi_vpa as string; // the ID the money was actually sent to
  }

  if (!upiVpa) throw conflict('The receiving UPI ID is not configured, so a payment cannot be recorded.');

  const duplicate = db.get('SELECT id FROM payments WHERE business_id = ? AND upi_reference = ?', [input.businessId, input.upiReference]);
  if (duplicate) throw conflict('That UPI reference has already been submitted for this business.');
  if (txnRef && db.get('SELECT id FROM payments WHERE txn_ref = ?', [txnRef])) {
    throw conflict('That payment intent already has a recorded payment.');
  }

  const id = uuid();
  db.run(
    `INSERT INTO payments (id, business_id, subscription_id, provider, period_start, period_end, amount_paise, status,
        upi_reference, txn_ref, upi_vpa, submitted_by, note, created_at, updated_at)
     VALUES (?, ?, ?, 'upi', ?, ?, ?, 'submitted', ?, ?, ?, ?, ?, ?, ?)`,
    [id, input.businessId, sub?.id ?? null, period.start, period.end, amountPaise, input.upiReference, txnRef, upiVpa, input.actorId, input.note ?? null, now, now],
  );
  if (input.intentId) {
    db.run('UPDATE payment_intents SET consumed_at = ? WHERE id = ?', [now, input.intentId]);
  }
  audit(db, {
    actorId: input.actorId, actorEmail: input.actorEmail, action: 'payment.submitted', entityType: 'payment', entityId: id,
    businessId: input.businessId, metadata: { upiReference: input.upiReference, amountPaise, upiVpa, intentId: input.intentId ?? null },
  });
  return db.get('SELECT * FROM payments WHERE id = ?', [id])!;
}

function nextInvoiceNo(db: Db, when: string): string {
  const year = new Date(when).getUTCFullYear();
  const fyStart = Date.UTC(year, 3, 1); // Indian financial year starts 1 April
  const start = new Date(when).getTime() >= fyStart ? year : year - 1;
  const label = `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
  const count = db.get('SELECT COUNT(*) AS c FROM payments WHERE invoice_no IS NOT NULL')?.c ?? 0;
  return `TG/${label}/${String(Number(count) + 1).padStart(4, '0')}`;
}

/** Only an administrator can move a payment to verified; this also opens the paid period. */
export function verifyPayment(db: Db, paymentId: string, adminId: string, adminEmail: string) {
  const payment = db.get('SELECT * FROM payments WHERE id = ?', [paymentId]);
  if (!payment) throw notFound('Payment not found.');
  if (payment.status === 'verified') return payment;
  if (payment.status === 'rejected') throw conflict('A rejected payment cannot be verified. Ask the business to submit a new reference.');
  const now = nowIso();
  const plan = getPlan(db);
  if (Number(payment.amount_paise) !== plan.amount_paise) {
    throw conflict('The recorded amount does not match the current plan price. Adjust the record before verifying.');
  }
  const invoiceNo = payment.invoice_no || nextInvoiceNo(db, now);
  db.run(`UPDATE payments SET status = 'verified', verified_by = ?, verified_at = ?, invoice_no = ?, updated_at = ? WHERE id = ?`, [
    adminId, now, invoiceNo, now, paymentId,
  ]);
  const sub = getSubscription(db, payment.business_id);
  if (!sub) {
    db.run(
      `INSERT INTO subscriptions (id, business_id, plan_id, status, current_period_start, current_period_end, created_at, updated_at)
       VALUES (?, ?, ?, 'active', ?, ?, ?, ?)`,
      [uuid(), payment.business_id, plan.id, payment.period_start, payment.period_end, now, now],
    );
  } else {
    db.run(
      `UPDATE subscriptions SET status = 'active', current_period_start = ?, current_period_end = ?, plan_id = ?, canceled_at = NULL, updated_at = ? WHERE id = ?`,
      [payment.period_start, payment.period_end, plan.id, now, sub.id],
    );
  }
  db.run('UPDATE payments SET subscription_id = ? WHERE id = ?', [getSubscription(db, payment.business_id)?.id ?? null, paymentId]);
  audit(db, {
    actorId: adminId, actorEmail: adminEmail, action: 'payment.verified', entityType: 'payment', entityId: paymentId,
    businessId: payment.business_id,
    metadata: { invoiceNo, amountPaise: payment.amount_paise, periodStart: payment.period_start, periodEnd: payment.period_end },
  });
  rewardReferrer(db, payment.business_id as string);
  return db.get('SELECT * FROM payments WHERE id = ?', [paymentId])!;
}

export function rejectPayment(db: Db, paymentId: string, adminId: string, adminEmail: string, note: string) {
  const payment = db.get('SELECT * FROM payments WHERE id = ?', [paymentId]);
  if (!payment) throw notFound('Payment not found.');
  if (payment.status === 'verified') throw conflict('A verified payment cannot be rejected.');
  const now = nowIso();
  db.run(`UPDATE payments SET status = 'rejected', verified_by = ?, verified_at = ?, note = ?, updated_at = ? WHERE id = ?`, [
    adminId, now, note, now, paymentId,
  ]);
  audit(db, {
    actorId: adminId, actorEmail: adminEmail, action: 'payment.rejected', entityType: 'payment', entityId: paymentId,
    businessId: payment.business_id, metadata: { note },
  });
  return db.get('SELECT * FROM payments WHERE id = ?', [paymentId])!;
}

/** Administrator-recorded payment (cash, bank transfer, or a UPI payment checked by hand). */
export function markPaidByAdmin(
  db: Db,
  input: { businessId: string; adminId: string; adminEmail: string; note: string; reference?: string | null; upiVpa: string },
) {
  const plan = getPlan(db);
  const period = nextPeriod(db, input.businessId);
  const sub = getSubscription(db, input.businessId);
  const now = nowIso();
  const id = uuid();
  db.run(
    `INSERT INTO payments (id, business_id, subscription_id, provider, period_start, period_end, amount_paise, status,
        upi_reference, upi_vpa, submitted_by, note, created_at, updated_at)
     VALUES (?, ?, ?, 'manual', ?, ?, ?, 'submitted', ?, ?, ?, ?, ?, ?)`,
    [id, input.businessId, sub?.id ?? null, period.start, period.end, plan.amount_paise,
      input.reference ?? null, input.upiVpa, input.adminId, input.note, now, now],
  );
  return verifyPayment(db, id, input.adminId, input.adminEmail);
}

export function cancelSubscription(db: Db, businessId: string, actorId: string, actorEmail: string) {
  const sub = getSubscription(db, businessId);
  if (!sub) throw badRequest('There is no subscription to cancel.');
  const now = nowIso();
  db.run(`UPDATE subscriptions SET status = 'canceled', canceled_at = ?, updated_at = ? WHERE id = ?`, [now, now, sub.id]);
  audit(db, { actorId, actorEmail, action: 'subscription.canceled', entityType: 'business', entityId: businessId, businessId });
  return refreshEntitlement(db, businessId);
}

export function listPayments(db: Db, businessId: string) {
  return db.all('SELECT * FROM payments WHERE business_id = ? ORDER BY created_at DESC', [businessId]);
}
