import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db';
import { requireAdmin } from '../lib/auth';
import { badRequest, conflict, notFound } from '../lib/errors';
import { asyncHandler } from '../lib/http';
import { nowIso, uuid } from '../lib/ids';
import { audit } from '../lib/audit';
import { integrationStatus } from '../env';
import { refreshEntitlement, verifyPayment, rejectPayment, markPaidByAdmin, getPlan } from '../services/subscription';
import { cardArtworkPdf, qrUrl } from '../services/qr';
import { notify } from '../services/notifications';
import { resolveUpiVpa } from '../services/payments/upi';
import { customerStats, customersCsv, listCustomers, listWithdrawals, restoreCustomer } from '../services/customers';

const ORDER_FLOW: Record<string, string[]> = {
  pending: ['confirmed', 'canceled'],
  confirmed: ['artwork_generated', 'canceled'],
  artwork_generated: ['manufacturing', 'canceled'],
  manufacturing: ['quality_check'],
  quality_check: ['dispatched'],
  dispatched: ['delivered'],
  delivered: [],
  canceled: [],
};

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
      cardOrders: one('SELECT COUNT(*) AS c FROM card_orders'),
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
      cardOrders: db.all('SELECT * FROM card_orders WHERE business_id = ? ORDER BY created_at DESC', [req.params.businessId]),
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

  router.get('/card-orders', asyncHandler((_req, res) => {
    const rows = db.all(
      `SELECT o.*, b.name AS business_name, b.category, s.name AS supplier_name, q.code AS qr_code
         FROM card_orders o JOIN businesses b ON b.id = o.business_id
         LEFT JOIN suppliers s ON s.id = o.supplier_id
         LEFT JOIN qr_codes q ON q.business_id = o.business_id
        ORDER BY o.created_at DESC LIMIT 200`,
    );
    res.json({
      orders: rows.map((o) => ({
        id: o.id, businessId: o.business_id, businessName: o.business_name, category: o.category, status: o.status,
        recipientName: o.recipient_name, phone: o.phone, addressLine1: o.address_line1, addressLine2: o.address_line2,
        city: o.city, state: o.state, pincode: o.pincode, supplierId: o.supplier_id, supplierName: o.supplier_name,
        qrCode: o.qr_code, trackingCarrier: o.tracking_carrier, trackingNumber: o.tracking_number,
        createdAt: o.created_at, dispatchedAt: o.dispatched_at, deliveredAt: o.delivered_at,
        allowedNext: ORDER_FLOW[o.status as string] ?? [],
      })),
    });
  }));

  router.patch('/card-orders/:orderId', asyncHandler((req, res) => {
    const input = z
      .object({
        status: z.enum(['pending', 'confirmed', 'artwork_generated', 'manufacturing', 'quality_check', 'dispatched', 'delivered', 'canceled']).optional(),
        supplierId: z.string().uuid().nullable().optional(),
        trackingCarrier: z.string().trim().max(80).nullable().optional(),
        trackingNumber: z.string().trim().max(80).nullable().optional(),
        notes: z.string().trim().max(500).nullable().optional(),
      })
      .parse(req.body);
    const order = db.get('SELECT * FROM card_orders WHERE id = ?', [req.params.orderId]);
    if (!order) throw notFound('Order not found.');
    const now = nowIso();
    if (input.status && input.status !== order.status) {
      const allowed = ORDER_FLOW[order.status as string] ?? [];
      if (!allowed.includes(input.status)) {
        throw conflict(`Cannot move an order from ${order.status} to ${input.status}. Allowed: ${allowed.join(', ') || 'none'}.`);
      }
      db.run('UPDATE card_orders SET status = ?, updated_at = ? WHERE id = ?', [input.status, now, order.id]);
      if (input.status === 'dispatched') db.run('UPDATE card_orders SET dispatched_at = ? WHERE id = ?', [now, order.id]);
      if (input.status === 'delivered') db.run('UPDATE card_orders SET delivered_at = ? WHERE id = ?', [now, order.id]);
      const owner = db.get('SELECT owner_id FROM businesses WHERE id = ?', [order.business_id]);
      if (owner?.owner_id) {
        notify(db, {
          profileId: owner.owner_id as string, businessId: order.business_id as string, kind: 'card_order_status',
          title: `Card order: ${String(input.status).replace('_', ' ')}`,
        });
      }
    }
    if (input.supplierId !== undefined) db.run('UPDATE card_orders SET supplier_id = ?, updated_at = ? WHERE id = ?', [input.supplierId, now, order.id]);
    if (input.trackingCarrier !== undefined) db.run('UPDATE card_orders SET tracking_carrier = ?, updated_at = ? WHERE id = ?', [input.trackingCarrier, now, order.id]);
    if (input.trackingNumber !== undefined) db.run('UPDATE card_orders SET tracking_number = ?, updated_at = ? WHERE id = ?', [input.trackingNumber, now, order.id]);
    if (input.notes !== undefined) db.run('UPDATE card_orders SET notes = ?, updated_at = ? WHERE id = ?', [input.notes, now, order.id]);
    audit(db, {
      actorId: req.user!.id, actorEmail: req.user!.email, action: 'card_order.updated', entityType: 'card_order',
      entityId: order.id as string, businessId: order.business_id as string, metadata: input as Record<string, unknown>,
    });
    res.json({ order: db.get('SELECT * FROM card_orders WHERE id = ?', [order.id]) });
  }));

  router.get('/card-orders/:orderId/export', asyncHandler((req, res) => {
    const order = db.get('SELECT * FROM card_orders WHERE id = ?', [req.params.orderId]);
    if (!order) throw notFound('Order not found.');
    const business = db.get('SELECT * FROM businesses WHERE id = ?', [order.business_id])!;
    const qr = db.get('SELECT * FROM qr_codes WHERE business_id = ?', [order.business_id]);
    if (!qr) throw badRequest('This business has no QR code.');
    const supplier = order.supplier_id ? db.get('SELECT * FROM suppliers WHERE id = ?', [order.supplier_id]) : null;
    res.json({
      productionExport: {
        orderId: order.id,
        generatedAt: nowIso(),
        businessName: business.name,
        businessCategory: business.category,
        logoUrl: business.logo_url,
        qrCode: qr.code,
        publicQrUrl: qrUrl(qr.code as string),
        quantity: 1,
        printDimensions: '105 x 148 mm (A6), 3 mm bleed, 300 dpi minimum',
        manufacturingInstructions: [
          'Matte black 350 gsm card, 3 mm bleed, champagne foil border.',
          'Print the QR at no less than 58 x 58 mm with a 4-module quiet zone.',
          'Keep the QR dark (#0B0B0C) on white; do not tint or overlay it.',
          'Do not regenerate or replace the QR: this code is permanent for the business.',
        ],
        shipTo: {
          name: order.recipient_name, phone: order.phone, addressLine1: order.address_line1,
          addressLine2: order.address_line2, city: order.city, state: order.state, pincode: order.pincode,
        },
        supplier: supplier ? { name: supplier.name, email: supplier.contact_email, phone: supplier.contact_phone } : null,
      },
    });
  }));

  router.get('/card-orders/:orderId/artwork.pdf', asyncHandler(async (req, res) => {
    const order = db.get('SELECT * FROM card_orders WHERE id = ?', [req.params.orderId]);
    if (!order) throw notFound('Order not found.');
    const business = db.get('SELECT * FROM businesses WHERE id = ?', [order.business_id])!;
    const qr = db.get('SELECT * FROM qr_codes WHERE business_id = ?', [order.business_id]);
    if (!qr) throw badRequest('This business has no QR code.');
    const pdf = await cardArtworkPdf({
      businessName: business.name as string, category: business.category as string,
      code: qr.code as string, publicUrl: qrUrl(qr.code as string),
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="tapgrow-artwork-${qr.code}.pdf"`);
    res.send(pdf);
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

  return router;
}
