import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db';
import { requireAdmin } from '../lib/auth';
import { badRequest, conflict, notFound } from '../lib/errors';
import { asyncHandler } from '../lib/http';
import { nowIso, uuid } from '../lib/ids';
import { audit } from '../lib/audit';
import { env, integrationStatus } from '../env';
import { refreshEntitlement, verifyPayment, rejectPayment, markPaidByAdmin, getPlan } from '../services/subscription';
import { notify } from '../services/notifications';
import { resolveUpiVpa } from '../services/payments/upi';
import { customerStats, customersCsv, listCustomers, listWithdrawals, restoreCustomer, stopCustomer } from '../services/customers';
import { CAMPAIGN_KINDS, audienceFor, campaignPreview, createCampaign, listCampaigns, markQueueRowSent, messageCostPaise, queueCampaign, queueForCampaign, renderMessage, recipientsFor, setQueueReplyNote, stopFromQueueRow, walletFor, creditWallet, setWinbackDays, winbackDays } from '../services/campaigns';
import { suggestCopy } from '../services/copy';
import { mintPasswordReset } from '../services/passwordReset';

export function adminRouter(db: Db): Router {
  const router = Router();
  router.use(requireAdmin);

  router.get('/integrations', (_req, res) => {
    res.json({ integrations: integrationStatus() });
  });

  router.get('/stats', asyncHandler((_req, res) => {
    const one = (sql: string, params: any[] = []) => Number(db.get(sql, params)?.c ?? 0);
    const plan = getPlan(db);
    const active = one("SELECT COUNT(*) AS c FROM subscriptions WHERE status = 'active'");
    res.json({
      users: one('SELECT COUNT(*) AS c FROM profiles'),
      businesses: one('SELECT COUNT(*) AS c FROM businesses WHERE is_demo = 0'),
      demoBusinesses: one('SELECT COUNT(*) AS c FROM businesses WHERE is_demo = 1'),
      activeSubscriptions: active,
      trialing: one("SELECT COUNT(*) AS c FROM subscriptions WHERE status = 'trialing'"),
      expired: one("SELECT COUNT(*) AS c FROM subscriptions WHERE status IN ('expired','canceled')"),
      mrrPaise: active * plan.amount_paise,
      pendingPayments: one("SELECT COUNT(*) AS c FROM payments WHERE status = 'submitted'"),
      verifiedPayments: one("SELECT COUNT(*) AS c FROM payments WHERE status = 'verified'"),
      collectedPaise: Number(db.get("SELECT COALESCE(SUM(amount_paise),0) AS c FROM payments WHERE status = 'verified'")?.c ?? 0),
      scans: one('SELECT COUNT(*) AS c FROM scan_events'),
      clicks: one('SELECT COUNT(*) AS c FROM click_events'),
      openTickets: one("SELECT COUNT(*) AS c FROM support_tickets WHERE status != 'resolved'"),
    });
  }));

  router.get('/businesses', asyncHandler((req, res) => {
    const query = String(req.query.query || '').trim();
    const rows = query
      ? db.all(
          `SELECT b.*, p.email AS owner_email FROM businesses b LEFT JOIN profiles p ON p.id = b.owner_id
            WHERE b.name LIKE ? OR b.slug LIKE ? OR p.email LIKE ? ORDER BY b.created_at DESC LIMIT 200`,
          [`%${query}%`, `%${query}%`, `%${query}%`],
        )
      : db.all(
          `SELECT b.*, p.email AS owner_email FROM businesses b LEFT JOIN profiles p ON p.id = b.owner_id
            ORDER BY b.created_at DESC LIMIT 200`,
        );
    res.json({
      businesses: rows.map((b) => ({
        id: b.id, name: b.name, slug: b.slug, category: b.category, status: b.status,
        ownerEmail: b.owner_email, isDemo: Number(b.is_demo) === 1, createdAt: b.created_at,
        published: Number(b.published) === 1,
        entitlement: refreshEntitlement(db, b.id as string),
        scans: Number(db.get('SELECT COUNT(*) AS c FROM scan_events WHERE business_id = ?', [b.id])?.c ?? 0),
      })),
    });
  }));

  router.get('/businesses/:businessId', asyncHandler((req, res) => {
    const business = db.get(
      `SELECT b.*, p.email AS owner_email, p.full_name AS owner_name FROM businesses b
        LEFT JOIN profiles p ON p.id = b.owner_id WHERE b.id = ?`,
      [req.params.businessId],
    );
    if (!business) throw notFound('Business not found.');
    res.json({
      business: {
        id: business.id, name: business.name, slug: business.slug, category: business.category, status: business.status,
        description: business.description, address: business.address, phone: business.phone,
        ownerEmail: business.owner_email, ownerName: business.owner_name, createdAt: business.created_at,
        published: Number(business.published) === 1, isDemo: Number(business.is_demo) === 1,
      },
      qr: db.get('SELECT code, status FROM qr_codes WHERE business_id = ?', [req.params.businessId]),
      subscription: db.get('SELECT * FROM subscriptions WHERE business_id = ?', [req.params.businessId]),
      entitlement: refreshEntitlement(db, req.params.businessId),
      payments: db.all('SELECT * FROM payments WHERE business_id = ? ORDER BY created_at DESC', [req.params.businessId]),
      destinations: db.all('SELECT * FROM destinations WHERE business_id = ? ORDER BY position', [req.params.businessId]),
    });
  }));

  router.post('/businesses/:businessId/suspend', asyncHandler((req, res) => {
    const business = db.get('SELECT * FROM businesses WHERE id = ?', [req.params.businessId]);
    if (!business) throw notFound('Business not found.');
    if (business.is_demo) throw badRequest('Demo businesses cannot be suspended.');
    db.run("UPDATE businesses SET status = 'suspended', updated_at = ? WHERE id = ?", [nowIso(), req.params.businessId]);
    audit(db, {
      actorId: req.user!.id, actorEmail: req.user!.email, action: 'business.suspended', entityType: 'business',
      entityId: req.params.businessId, businessId: req.params.businessId,
    });
    res.json({ ok: true, status: 'suspended' });
  }));

  router.post('/businesses/:businessId/reinstate', asyncHandler((req, res) => {
    const business = db.get('SELECT * FROM businesses WHERE id = ?', [req.params.businessId]);
    if (!business) throw notFound('Business not found.');
    db.run("UPDATE businesses SET status = 'active', updated_at = ? WHERE id = ?", [nowIso(), req.params.businessId]);
    audit(db, {
      actorId: req.user!.id, actorEmail: req.user!.email, action: 'business.reinstated', entityType: 'business',
      entityId: req.params.businessId, businessId: req.params.businessId,
    });
    res.json({ ok: true, status: 'active' });
  }));

  router.post('/businesses/:businessId/mark-paid', asyncHandler((req, res) => {
    const input = z
      .object({
        note: z.string().trim().min(3).max(300),
        reference: z.string().trim().max(40).optional().nullable(),
        upiVpa: z.string().trim().max(120).optional().nullable(),
      })
      .parse(req.body);
    const upiVpa = (input.upiVpa || resolveUpiVpa(db)).trim();
    if (!upiVpa) throw badRequest('Record which UPI ID the money reached: set upi_vpa in settings or pass it with this request.');
    const payment = markPaidByAdmin(db, {
      businessId: req.params.businessId, adminId: req.user!.id, adminEmail: req.user!.email,
      note: input.note, reference: input.reference ?? null, upiVpa,
    });
    const owner = db.get('SELECT owner_id FROM businesses WHERE id = ?', [req.params.businessId]);
    if (owner?.owner_id) {
      notify(db, {
        profileId: owner.owner_id as string, businessId: req.params.businessId, kind: 'payment_verified',
        title: 'Payment recorded', body: `Your TapGrow subscription is active until ${String(payment.period_end).slice(0, 10)}.`,
      });
    }
    res.status(201).json({ payment });
  }));

  router.get('/payments', asyncHandler((req, res) => {
    const status = String(req.query.status || '');
    const rows = status
      ? db.all(
          `SELECT p.*, b.name AS business_name, b.slug FROM payments p JOIN businesses b ON b.id = p.business_id
            WHERE p.status = ? ORDER BY p.created_at DESC LIMIT 200`,
          [status],
        )
      : db.all(
          `SELECT p.*, b.name AS business_name, b.slug FROM payments p JOIN businesses b ON b.id = p.business_id
            ORDER BY p.created_at DESC LIMIT 200`,
        );
    res.json({
      payments: rows.map((p) => ({
        id: p.id, businessId: p.business_id, businessName: p.business_name, provider: p.provider, status: p.status,
        amountPaise: p.amount_paise, upiReference: p.upi_reference, txnRef: p.txn_ref, upiVpa: p.upi_vpa, invoiceNo: p.invoice_no,
        periodStart: p.period_start, periodEnd: p.period_end, createdAt: p.created_at, verifiedAt: p.verified_at, note: p.note,
      })),
    });
  }));

  router.post('/payments/:paymentId/verify', asyncHandler((req, res) => {
    const payment = verifyPayment(db, req.params.paymentId, req.user!.id, req.user!.email);
    const owner = db.get('SELECT owner_id FROM businesses WHERE id = ?', [payment.business_id]);
    if (owner?.owner_id) {
      notify(db, {
        profileId: owner.owner_id as string, businessId: payment.business_id as string, kind: 'payment_verified',
        title: 'Payment verified', body: `Receipt ${payment.invoice_no}. Subscription active until ${String(payment.period_end).slice(0, 10)}.`,
      });
    }
    res.json({ payment });
  }));

  router.post('/payments/:paymentId/reject', asyncHandler((req, res) => {
    const { note } = z.object({ note: z.string().trim().min(3).max(300) }).parse(req.body);
    const payment = rejectPayment(db, req.params.paymentId, req.user!.id, req.user!.email, note);
    const owner = db.get('SELECT owner_id FROM businesses WHERE id = ?', [payment.business_id]);
    if (owner?.owner_id) {
      notify(db, {
        profileId: owner.owner_id as string, businessId: payment.business_id as string, kind: 'payment_rejected',
        title: 'Payment reference could not be verified', body: note,
      });
    }
    res.json({ payment });
  }));

  router.get('/suppliers', asyncHandler((_req, res) => {
    res.json({ suppliers: db.all('SELECT * FROM suppliers ORDER BY created_at DESC') });
  }));

  router.post('/suppliers', asyncHandler((req, res) => {
    const input = z
      .object({
        name: z.string().trim().min(2).max(120),
        contactEmail: z.string().trim().email().optional().nullable(),
        contactPhone: z.string().trim().max(20).optional().nullable(),
        address: z.string().trim().max(300).optional().nullable(),
      })
      .parse(req.body);
    const id = uuid();
    db.run('INSERT INTO suppliers (id, name, contact_email, contact_phone, address, active, created_at) VALUES (?,?,?,?,?,1,?)', [
      id, input.name, input.contactEmail ?? null, input.contactPhone ?? null, input.address ?? null, nowIso(),
    ]);
    audit(db, { actorId: req.user!.id, actorEmail: req.user!.email, action: 'supplier.created', entityType: 'supplier', entityId: id });
    res.status(201).json({ supplier: db.get('SELECT * FROM suppliers WHERE id = ?', [id]) });
  }));

  router.get('/users', asyncHandler((_req, res) => {
    const rows = db.all(
      `SELECT p.id, p.email, p.full_name, p.role, p.email_verified, p.created_at, p.last_login_at,
              (SELECT COUNT(*) FROM memberships m WHERE m.profile_id = p.id) AS businesses
         FROM profiles p ORDER BY p.created_at DESC LIMIT 200`,
    );
    res.json({
      users: rows.map((u) => ({
        id: u.id, email: u.email, fullName: u.full_name, role: u.role, emailVerified: Number(u.email_verified) === 1,
        businesses: Number(u.businesses), createdAt: u.created_at, lastLoginAt: u.last_login_at,
      })),
    });
  }));

  /**
   * Mints a password reset for an account and shows the link once.
   *
   * The token is stored nowhere: only its hash goes into auth_tokens, so the link exists in this
   * response and nowhere else. It is not emailed, and the audit row records that a reset was
   * minted, by whom and when, never the link itself.
   */
  router.post('/users/:userId/password-reset', asyncHandler(async (req, res) => {
    const user = db.get('SELECT id, email, role FROM profiles WHERE id = ?', [req.params.userId]);
    if (!user) throw notFound('User not found.');
    const { token, expiresAt } = mintPasswordReset(db, String(user.id));
    audit(db, {
      actorId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'admin.password_reset_minted',
      entityType: 'profile',
      entityId: String(user.id),
      metadata: { email: user.email, expiresAt },
    });
    res.json({ url: `${env.appUrl}/reset-password?token=${token}`, expiresAt, email: user.email });
  }));

  /**
   * The most recent mail that failed for this account, so an operator can still get the person in
   * while the mail provider refuses. Read-only: nothing is resent and no row is modified.
   */
  router.get('/users/:userId/mail-failure', asyncHandler(async (req, res) => {
    const user = db.get('SELECT id, email FROM profiles WHERE id = ?', [req.params.userId]);
    if (!user) throw notFound('User not found.');
    const row = db.get(
      `SELECT id, subject, kind, error, created_at, body FROM email_outbox
        WHERE lower(to_email) = lower(?) AND status = 'failed'
        ORDER BY created_at DESC LIMIT 1`,
      [user.email],
    );
    res.json({
      failure: row
        ? { id: row.id, kind: row.kind, subject: row.subject, error: row.error, createdAt: row.created_at, body: row.body }
        : null,
    });
  }));

  /**
   * Captured customers. Read-only: a customer is created by the customer on the public page, and
   * consent is never granted or withdrawn from here, because an admin typing a tick is not
   * evidence that the customer agreed to anything.
   */
  router.get('/customers/stats', asyncHandler((_req, res) => {
    res.json(customerStats(db));
  }));

  router.get('/customers', asyncHandler((req, res) => {
    const consent = String(req.query.consent || 'all');
    const allowed = ['all', 'whatsapp', 'sms', 'none', 'removed'];
    if (!allowed.includes(consent)) throw badRequest('Unknown consent filter.');
    const month = req.query.birthdayMonth ? Number(req.query.birthdayMonth) : null;
    if (month !== null && (!Number.isInteger(month) || month < 1 || month > 12)) throw badRequest('Birthday month must be 1 to 12.');
    const page = listCustomers(db, {
      businessId: req.query.businessId ? String(req.query.businessId) : undefined,
      q: req.query.q ? String(req.query.q).trim().slice(0, 80) : undefined,
      consent: consent as 'all' | 'whatsapp' | 'sms' | 'none' | 'removed',
      birthdayMonth: month,
      limit: req.query.limit ? Number(req.query.limit) : 50,
      offset: req.query.offset ? Number(req.query.offset) : 0,
    });
    // Totals follow the filter: a filtered view must not sit under platform-wide counts.
    res.json({ ...page, count: page.customers.length, stats: customerStats(db, req.query.businessId ? String(req.query.businessId) : undefined) });
  }));

  router.get('/customers/withdrawals', asyncHandler((req, res) => {
    res.json({
      withdrawals: listWithdrawals(db, req.query.businessId ? String(req.query.businessId) : undefined, 100),
    });
  }));

  /**
   * Puts a number back after the customer asks to be added again. It clears the block only: consent
   * stays at zero, so the customer has to tick a box themselves before anything can be sent.
   */
  router.post('/customers/:customerId/restore', asyncHandler((req, res) => {
    const { note } = z.object({ note: z.string().trim().min(3).max(300) }).parse(req.body);
    const customer = restoreCustomer(db, req.params.customerId, { id: req.user!.id, email: req.user!.email }, note);
    if (!customer) throw notFound('Customer not found.');
    audit(db, {
      actorId: req.user!.id, actorEmail: req.user!.email, action: 'customer.restored', entityType: 'customer',
      entityId: req.params.customerId, businessId: customer.business_id as string, metadata: { note },
    });
    res.json({ ok: true, customer: { id: customer.id, marketingEligible: false } });
  }));

  router.get('/customers.csv', asyncHandler((req, res) => {
    const businessId = req.query.businessId ? String(req.query.businessId) : undefined;
    const csv = customersCsv(db, businessId);
    // Personal data leaving the system is worth a record of who took it and when.
    audit(db, {
      actorId: req.user!.id, actorEmail: req.user!.email, action: 'customers.exported', entityType: 'customer',
      entityId: businessId || 'all', businessId: businessId || null,
      metadata: { scope: businessId ? 'business' : 'all' },
    });
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="tapgrow-customers-${stamp}.csv"`);
    res.send(csv);
  }));

  router.get('/audit-logs', asyncHandler((req, res) => {
    const businessId = String(req.query.businessId || '');
    const rows = businessId
      ? db.all('SELECT * FROM audit_logs WHERE business_id = ? ORDER BY created_at DESC LIMIT 200', [businessId])
      : db.all('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 200');
    res.json({
      logs: rows.map((l) => ({
        id: l.id, action: l.action, actorEmail: l.actor_email, entityType: l.entity_type, entityId: l.entity_id,
        businessId: l.business_id, metadata: l.metadata ? JSON.parse(l.metadata as string) : null, createdAt: l.created_at,
      })),
    });
  }));

  router.get('/feedback', asyncHandler((_req, res) => {
    const rows = db.all(
      `SELECT f.*, b.name AS business_name FROM feedback f LEFT JOIN businesses b ON b.id = f.business_id
        ORDER BY f.created_at DESC LIMIT 200`,
    );
    res.json({
      feedback: rows.map((f) => ({
        id: f.id, businessName: f.business_name, name: f.name, phone: f.phone, rating: f.rating,
        message: f.message, status: f.status, createdAt: f.created_at,
      })),
    });
  }));

  router.patch('/feedback/:feedbackId', asyncHandler((req, res) => {
    const { status } = z.object({ status: z.enum(['new', 'read', 'resolved']) }).parse(req.body);
    const row = db.get('SELECT id FROM feedback WHERE id = ?', [req.params.feedbackId]);
    if (!row) throw notFound('Feedback not found.');
    db.run('UPDATE feedback SET status = ? WHERE id = ?', [status, req.params.feedbackId]);
    res.json({ ok: true, status });
  }));

  router.get('/referrals', asyncHandler((_req, res) => {
    const referrals = db.all(
      `SELECT r.*, rb.name AS referrer_name, db2.name AS referred_name, rb.referrals_enabled AS referrer_enabled
         FROM referrals r
         LEFT JOIN businesses rb ON rb.id = r.referrer_business_id
         LEFT JOIN businesses db2 ON db2.id = r.referred_business_id
        ORDER BY r.created_at DESC LIMIT 200`,
    );
    const rewards = db.all(
      `SELECT c.*, b.name AS business_name FROM reward_credits c LEFT JOIN businesses b ON b.id = c.business_id
        ORDER BY c.created_at DESC LIMIT 200`,
    );
    res.json({
      referrals: referrals.map((r) => ({
        id: r.id, code: r.code, referrerId: r.referrer_business_id, referrerName: r.referrer_name,
        referrerEnabled: Number(r.referrer_enabled) === 1,
        referredName: r.referred_name, referredEmail: r.referred_email, status: r.status,
        createdAt: r.created_at, verifiedAt: r.verified_at, flaggedReason: r.flagged_reason,
      })),
      rewards: rewards.map((c) => ({
        id: c.id, businessName: c.business_name, months: c.months, reason: c.reason, status: c.status,
        appliedAt: c.applied_at, approvedAt: c.approved_at, createdAt: c.created_at,
      })),
    });
  }));

  router.post('/referrals/:referralId/verify', asyncHandler((req, res) => {
    const row = db.get('SELECT * FROM referrals WHERE id = ?', [req.params.referralId]);
    if (!row) throw notFound('Referral not found.');
    db.run("UPDATE referrals SET status = 'verified', verified_at = ?, flagged_reason = NULL WHERE id = ?", [nowIso(), row.id]);
    audit(db, {
      actorId: req.user!.id, actorEmail: req.user!.email, action: 'referral.verified', entityType: 'referral',
      entityId: row.id as string, businessId: row.referrer_business_id as string, metadata: { code: row.code },
    });
    res.json({ ok: true, status: 'verified' });
  }));

  router.post('/referrals/:referralId/flag', asyncHandler((req, res) => {
    const { reason } = z.object({ reason: z.string().trim().min(3).max(200) }).parse(req.body);
    const row = db.get('SELECT * FROM referrals WHERE id = ?', [req.params.referralId]);
    if (!row) throw notFound('Referral not found.');
    db.run("UPDATE referrals SET status = 'flagged', flagged_reason = ? WHERE id = ?", [reason, row.id]);
    audit(db, {
      actorId: req.user!.id, actorEmail: req.user!.email, action: 'referral.flagged', entityType: 'referral',
      entityId: row.id as string, businessId: row.referrer_business_id as string, metadata: { reason },
    });
    res.json({ ok: true, status: 'flagged' });
  }));

  router.post('/rewards/:creditId/approve', asyncHandler((req, res) => {
    const row = db.get('SELECT * FROM reward_credits WHERE id = ?', [req.params.creditId]);
    if (!row) throw notFound('Reward not found.');
    if (row.applied_at) throw conflict('That credit has already been applied.');
    db.run("UPDATE reward_credits SET status = 'approved', approved_at = ?, approved_by = ? WHERE id = ?", [nowIso(), req.user!.id, row.id]);
    audit(db, {
      actorId: req.user!.id, actorEmail: req.user!.email, action: 'reward.approved', entityType: 'reward_credit',
      entityId: row.id as string, businessId: row.business_id as string, metadata: { months: row.months },
    });
    res.json({ ok: true, status: 'approved' });
  }));

  router.post('/rewards/:creditId/reject', asyncHandler((req, res) => {
    const row = db.get('SELECT * FROM reward_credits WHERE id = ?', [req.params.creditId]);
    if (!row) throw notFound('Reward not found.');
    if (row.applied_at) throw conflict('That credit has already been applied.');
    db.run("UPDATE reward_credits SET status = 'rejected', approved_by = ? WHERE id = ?", [req.user!.id, row.id]);
    audit(db, {
      actorId: req.user!.id, actorEmail: req.user!.email, action: 'reward.rejected', entityType: 'reward_credit',
      entityId: row.id as string, businessId: row.business_id as string, metadata: {},
    });
    res.json({ ok: true, status: 'rejected' });
  }));

  router.patch('/businesses/:businessId/referrals', asyncHandler((req, res) => {
    const { enabled } = z.object({ enabled: z.boolean() }).parse(req.body);
    const row = db.get('SELECT id FROM businesses WHERE id = ?', [req.params.businessId]);
    if (!row) throw notFound('Business not found.');
    db.run('UPDATE businesses SET referrals_enabled = ?, updated_at = ? WHERE id = ?', [enabled ? 1 : 0, nowIso(), row.id]);
    audit(db, {
      actorId: req.user!.id, actorEmail: req.user!.email, action: 'referral.settings_changed', entityType: 'business',
      entityId: row.id as string, businessId: row.id as string, metadata: { enabled },
    });
    res.json({ ok: true, enabled });
  }));

  router.get('/tickets', asyncHandler((_req, res) => {
    const rows = db.all(
      `SELECT t.*, p.email AS owner_email, b.name AS business_name FROM support_tickets t
         LEFT JOIN profiles p ON p.id = t.profile_id LEFT JOIN businesses b ON b.id = t.business_id
        ORDER BY t.created_at DESC LIMIT 200`,
    );
    res.json({
      tickets: rows.map((t) => ({
        id: t.id, subject: t.subject, message: t.message, status: t.status, priority: t.priority,
        ownerEmail: t.owner_email, businessName: t.business_name, createdAt: t.created_at,
        replies: db.all('SELECT body, is_admin, created_at FROM support_ticket_replies WHERE ticket_id = ? ORDER BY created_at', [t.id]),
      })),
    });
  }));

  router.post('/tickets/:ticketId/reply', asyncHandler((req, res) => {
    const input = z.object({ body: z.string().trim().min(2).max(2000), status: z.enum(['open', 'pending', 'resolved']).optional() }).parse(req.body);
    const ticket = db.get('SELECT * FROM support_tickets WHERE id = ?', [req.params.ticketId]);
    if (!ticket) throw notFound('Ticket not found.');
    const now = nowIso();
    db.run('INSERT INTO support_ticket_replies (id, ticket_id, profile_id, body, is_admin, created_at) VALUES (?,?,?,?,1,?)', [
      uuid(), ticket.id, req.user!.id, input.body, now,
    ]);
    db.run('UPDATE support_tickets SET status = ?, updated_at = ? WHERE id = ?', [input.status ?? 'pending', now, ticket.id]);
    notify(db, { profileId: ticket.profile_id as string, businessId: ticket.business_id as string, kind: 'ticket_reply', title: 'Support replied', body: input.body });
    res.status(201).json({ ok: true });
  }));

  router.get('/settings', asyncHandler((_req, res) => {
    const rows = db.all('SELECT * FROM platform_settings ORDER BY key');
    res.json({ settings: rows.map((r) => ({ key: r.key, value: r.value, updatedAt: r.updated_at })) });
  }));

  router.put('/settings', asyncHandler((req, res) => {
    const input = z.object({ key: z.string().trim().min(2).max(60), value: z.string().trim().max(500) }).parse(req.body);
    db.run(
      `INSERT INTO platform_settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
      [input.key, input.value, nowIso(), req.user!.id],
    );
    audit(db, { actorId: req.user!.id, actorEmail: req.user!.email, action: 'settings.updated', entityType: 'platform_setting', entityId: input.key });
    res.json({ ok: true });
  }));

  /**
   * The WhatsApp connection, per business. The bot sends from the business's own number, which has to
   * be registered on the WhatsApp Business Platform with approved templates; automating WhatsApp Web
   * on a business number gets that number banned. So a business without a connection is a business
   * that cannot send, and this screen is where that state is visible and worked through.
   */
  const WHATSAPP_STATUSES = ['not_connected', 'pending', 'connected', 'failed'] as const;
  const TEMPLATE_STATUSES = ['none', 'submitted', 'approved', 'rejected'] as const;

  router.get('/whatsapp', asyncHandler((_req, res) => {
    const rows = db.all(
      `SELECT b.id AS business_id, b.name, b.category, b.is_demo,
              w.id AS connection_id, w.number, w.display_name, w.waba_id, w.phone_number_id,
              w.status, w.template_status, w.last_error, w.note, w.connected_at, w.status_changed_at
         FROM businesses b
         LEFT JOIN whatsapp_connections w ON w.business_id = b.id
        ORDER BY (w.status = 'connected') DESC, b.name`,
    );
    const connections = rows.map((r) => ({
      businessId: r.business_id, name: r.name, category: r.category, isDemo: Number(r.is_demo) === 1,
      connection: r.connection_id
        ? {
            id: r.connection_id, number: r.number, displayName: r.display_name, wabaId: r.waba_id,
            phoneNumberId: r.phone_number_id, status: r.status, templateStatus: r.template_status,
            lastError: r.last_error, note: r.note, connectedAt: r.connected_at, statusChangedAt: r.status_changed_at,
          }
        : null,
    }));
    const count = (status: string) => connections.filter((c) => (c.connection?.status ?? 'not_connected') === status).length;
    res.json({
      connections,
      summary: {
        businesses: connections.length,
        connected: count('connected'),
        pending: count('pending'),
        failed: count('failed'),
        notConnected: count('not_connected'),
        templatesApproved: connections.filter((c) => c.connection?.templateStatus === 'approved').length,
      },
      statuses: WHATSAPP_STATUSES,
      templateStatuses: TEMPLATE_STATUSES,
    });
  }));

  router.put('/whatsapp/:businessId', asyncHandler((req, res) => {
    const business = db.get('SELECT id, name FROM businesses WHERE id = ?', [req.params.businessId]);
    if (!business) throw notFound('Business not found.');
    const input = z
      .object({
        number: z.string().trim().max(20).optional().nullable(),
        displayName: z.string().trim().max(120).optional().nullable(),
        wabaId: z.string().trim().max(60).optional().nullable(),
        phoneNumberId: z.string().trim().max(60).optional().nullable(),
        status: z.enum(WHATSAPP_STATUSES).optional(),
        templateStatus: z.enum(TEMPLATE_STATUSES).optional(),
        lastError: z.string().trim().max(300).optional().nullable(),
        note: z.string().trim().max(300).optional().nullable(),
      })
      .parse(req.body);

    if (input.number) {
      const digits = input.number.replace(/[^\d]/g, '');
      if (digits.length < 10 || digits.length > 15) throw badRequest('A WhatsApp number needs 10 to 15 digits, country code included.');
    }
    // Sending is impossible without both a registered number and approved templates, so a connection
    // cannot be marked connected without them. The screen says why rather than letting it happen.
    const existing = db.get('SELECT * FROM whatsapp_connections WHERE business_id = ?', [req.params.businessId]);
    const number = input.number !== undefined ? (input.number ? input.number.replace(/[^\d]/g, '') : null) : existing?.number ?? null;
    const templateStatus = input.templateStatus ?? existing?.template_status ?? 'none';
    const status = input.status ?? existing?.status ?? 'not_connected';
    if (status === 'connected' && !number) throw badRequest('A connection cannot be marked connected without the business\'s WhatsApp number.');
    if (status === 'connected' && templateStatus !== 'approved') {
      throw badRequest('A connection cannot be marked connected before Meta approves at least one message template.');
    }

    const now = nowIso();
    if (existing) {
      db.run(
        `UPDATE whatsapp_connections
            SET number = ?, display_name = ?, waba_id = ?, phone_number_id = ?, status = ?, template_status = ?,
                last_error = ?, note = ?, connected_at = ?, status_changed_at = ?, updated_at = ?
          WHERE business_id = ?`,
        [
          number,
          input.displayName !== undefined ? input.displayName : existing.display_name,
          input.wabaId !== undefined ? input.wabaId : existing.waba_id,
          input.phoneNumberId !== undefined ? input.phoneNumberId : existing.phone_number_id,
          status,
          templateStatus,
          input.lastError !== undefined ? input.lastError : existing.last_error,
          input.note !== undefined ? input.note : existing.note,
          status === 'connected' ? existing.connected_at ?? now : existing.connected_at ?? null,
          status !== existing.status ? now : existing.status_changed_at,
          now,
          req.params.businessId,
        ],
      );
    } else {
      db.run(
        `INSERT INTO whatsapp_connections (id, business_id, number, display_name, waba_id, phone_number_id, status,
            template_status, last_error, note, connected_at, status_changed_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          uuid(), req.params.businessId, number, input.displayName ?? null, input.wabaId ?? null,
          input.phoneNumberId ?? null, status, templateStatus, input.lastError ?? null, input.note ?? null,
          status === 'connected' ? now : null, now, now, now,
        ],
      );
    }
    audit(db, {
      actorId: req.user!.id, actorEmail: req.user!.email, action: 'whatsapp.connection_updated',
      entityType: 'whatsapp_connection', entityId: req.params.businessId, businessId: req.params.businessId,
      metadata: { status, templateStatus },
    });
    res.json({ ok: true });
  }));

  /**
   * Campaigns, dry run only. Nothing here sends: no queue, no wallet, no send action. The audience is
   * counted first, split by what each customer actually agreed to, because a cafe with fifty numbers
   * may have six it can legally message.
   */
  router.get('/campaigns/audience', asyncHandler((req, res) => {
    const businessId = String(req.query.businessId || '');
    const kind = String(req.query.kind || 'festival');
    if (!CAMPAIGN_KINDS.includes(kind as any)) throw badRequest('That is not a campaign kind.');
    if (!businessId) throw badRequest('Pick a business first.');
    const lapsedDays = req.query.lapsedDays !== undefined ? Number(req.query.lapsedDays) : winbackDays(db, businessId);
    if (!Number.isInteger(lapsedDays) || lapsedDays < 1 || lapsedDays > 3650) throw badRequest('The win-back window is a whole number of days, 1 to 3650.');
    res.json({ audience: audienceFor(db, businessId, kind as any, { lapsedDays }), kinds: CAMPAIGN_KINDS, winbackDays: lapsedDays });
  }));

  router.put('/campaigns/settings', asyncHandler((req, res) => {
    const input = z.object({ businessId: z.string().uuid(), winbackDays: z.number().int().min(1).max(3650) }).parse(req.body);
    const days = setWinbackDays(db, input.businessId, input.winbackDays);
    audit(db, {
      actorId: req.user!.id, actorEmail: req.user!.email, action: 'campaign.settings_updated',
      entityType: 'campaign_settings', entityId: input.businessId, businessId: input.businessId, metadata: { winbackDays: days },
    });
    res.json({ winbackDays: days });
  }));

  /**
   * Candidate copy for a campaign, from the library. Nothing here calls a model or leaves the
   * building: the frames are vetted text with the four variables the data supports, and a frame that
   * needs an offer is absent when the business has none.
   */
  router.get('/campaigns/copy', asyncHandler(async (req, res) => {
    const kind = String(req.query.kind || 'festival');
    if (!CAMPAIGN_KINDS.includes(kind as any)) throw badRequest('That is not a campaign kind.');
    const businessId = String(req.query.businessId || '');
    const business = businessId ? db.get('SELECT id, category, capture_offer_enabled, capture_offer_percent FROM businesses WHERE id = ?', [businessId]) : null;
    if (businessId && !business) throw notFound('Business not found.');
    const result = await suggestCopy(
      { kind: kind as any, occasion: String(req.query.occasion || ''), category: String(business?.category ?? 'other') },
      { hasOffer: Number(business?.capture_offer_enabled) === 1 },
    );
    res.json(result);
  }));

  router.get('/campaigns', asyncHandler((req, res) => {
    const businessId = String(req.query.businessId || '');
    if (!businessId) throw badRequest('Pick a business first.');
    res.json({ campaigns: listCampaigns(db, businessId) });
  }));

  router.post('/campaigns', asyncHandler((req, res) => {
    const input = z
      .object({
        businessId: z.string().uuid(),
        kind: z.enum(CAMPAIGN_KINDS),
        name: z.string().trim().min(2).max(120),
        occasion: z.string().trim().max(80).optional().nullable(),
        body: z.string().trim().min(2).max(1024),
      })
      .parse(req.body);
    const campaign = createCampaign(db, { ...input, createdBy: req.user!.id });
    audit(db, {
      actorId: req.user!.id, actorEmail: req.user!.email, action: 'campaign.created',
      entityType: 'campaign', entityId: campaign.id, businessId: input.businessId, metadata: { kind: input.kind },
    });
    res.status(201).json({ campaign });
  }));

  router.get('/campaigns/:campaignId/preview', asyncHandler((req, res) => {
    res.json(campaignPreview(db, req.params.campaignId));
  }));

  router.post('/campaigns/preview', asyncHandler((req, res) => {
    const input = z
      .object({
        businessId: z.string().uuid(),
        kind: z.enum(CAMPAIGN_KINDS),
        body: z.string().trim().min(2).max(1024),
        lapsedDays: z.number().int().min(1).max(3650).optional(),
      })
      .parse(req.body);
    const business = db.get('SELECT name FROM businesses WHERE id = ?', [input.businessId]);
    if (!business) throw notFound('Business not found.');
    const audience = audienceFor(db, input.businessId, input.kind, { lapsedDays: input.lapsedDays });
    const recipients = recipientsFor(db, input.businessId, input.kind, 200, { lapsedDays: input.lapsedDays });
    res.json({
      audience,
      count: audience.forKind,
      recipients: recipients.map((r) => ({
        ...r,
        rendered: renderMessage(input.body, {
          name: r.name, business: business.name as string,
          offer: r.offerPercent === null ? null : `${r.offerPercent}%`,
          birthDay: r.birthDay, birthMonth: r.birthMonth,
        }),
      })),
    });
  }));

  /** The message balance and the queue. Nothing here sends: a queue row is a record, not a send. */
  router.get('/whatsapp/wallet', asyncHandler((req, res) => {
    const businessId = String(req.query.businessId || '');
    if (!businessId) throw badRequest('Pick a business first.');
    res.json({ wallet: walletFor(db, businessId), costPaise: messageCostPaise(db) });
  }));

  router.post('/whatsapp/wallet', asyncHandler((req, res) => {
    const input = z
      .object({
        businessId: z.string().uuid(),
        messages: z.number().int().min(-100000).max(100000),
        note: z.string().trim().max(200).optional().nullable(),
      })
      .parse(req.body);
    const wallet = creditWallet(db, { ...input, actorEmail: req.user!.email });
    audit(db, {
      actorId: req.user!.id, actorEmail: req.user!.email, action: 'wallet.adjusted',
      entityType: 'whatsapp_wallet', entityId: input.businessId, businessId: input.businessId,
      metadata: { messages: input.messages },
    });
    res.status(201).json({ wallet });
  }));

  router.post('/campaigns/:campaignId/queue', asyncHandler((req, res) => {
    const result = queueCampaign(db, req.params.campaignId, req.user!.email);
    audit(db, {
      actorId: req.user!.id, actorEmail: req.user!.email, action: 'campaign.queued',
      entityType: 'campaign', entityId: req.params.campaignId, metadata: { queued: result.queued, blocked: result.blocked },
    });
    res.status(201).json(result);
  }));

  router.get('/campaigns/:campaignId/queue', asyncHandler((req, res) => {
    res.json({ rows: queueForCampaign(db, req.params.campaignId) });
  }));

  /**
   * A customer asked to stop, read by the operator on their own phone.
   *
   * There is no WhatsApp connection, so a reply never reaches this app. This is how the person who
   * read it records it, and it sets the same flag the counts read: after this the customer is not
   * counted as reachable anywhere.
   */
  router.post('/campaigns/:campaignId/queue/:rowId/asked-to-stop', asyncHandler((req, res) => {
    const note = String(z.object({ note: z.string().max(300).optional() }).parse(req.body ?? {}).note ?? '');
    const result = stopFromQueueRow(db, req.params.campaignId, req.params.rowId, { id: req.user!.id, email: req.user!.email }, note);
    res.json(result);
  }));

  /** A note that this person answered, kept on the row because the message itself is on a phone. */
  router.post('/campaigns/:campaignId/queue/:rowId/reply', asyncHandler((req, res) => {
    const note = z.object({ note: z.string().max(300) }).parse(req.body ?? {}).note;
    res.json({ rows: setQueueReplyNote(db, req.params.campaignId, req.params.rowId, note) });
  }));

  /** The same stop, from the customer record, for when the operator is not on the campaign screen. */
  router.post('/customers/:customerId/stop', asyncHandler((req, res) => {
    const note = String(z.object({ note: z.string().max(300).optional() }).parse(req.body ?? {}).note ?? '');
    const customer = stopCustomer(db, req.params.customerId, { id: req.user!.id, email: req.user!.email }, note);
    if (!customer) throw notFound('Customer not found.');
    res.json({ customer });
  }));

  /**
   * The operator's own record that they sent one message by hand.
   *
   * Nothing is transmitted. This marks a row in a list so the queue stops being a to-do the
   * operator has to remember, and the audit log keeps who marked it and when.
   */
  router.post('/campaigns/:campaignId/queue/:rowId/marked-sent', asyncHandler((req, res) => {
    const sent = z.object({ sent: z.boolean() }).parse(req.body ?? {}).sent;
    const rows = markQueueRowSent(db, req.params.campaignId, req.params.rowId, req.user!.email, sent);
    audit(db, {
      actorId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'campaign.queue_marked_sent',
      entityType: 'campaign',
      entityId: req.params.campaignId,
      metadata: { rowId: req.params.rowId, sent },
    });
    res.json({ rows });
  }));

  return router;
}
