import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db';
import { businessAccess, getBusinessAccess, requireAuth, requireBusiness } from '../lib/auth';
import { AppError, badRequest, conflict, forbidden, notFound } from '../lib/errors';
import { asyncHandler } from '../lib/http';
import { nowIso, uuid } from '../lib/ids';
import { audit } from '../lib/audit';
import {
  businessInputSchema, cardOrderSchema, destinationSchema, upiReferenceSchema, externalUrl,
} from '../lib/validate';
import {
  assertUniqueName, businessSummary, createBusiness, setPublished, updateBusiness,
} from '../services/business';
import { analytics, overview, type RangeKey } from '../services/analytics';
import { cardArtworkPdf, invoicePdf, qrDataUrl, qrPng, qrSvg, qrUrl } from '../services/qr';
import {
  cancelSubscription, getPlan, getSubscription, listPayments, nextPeriod, refreshEntitlement, startTrial, submitPayment,
} from '../services/subscription';
import { getPaymentProvider } from '../services/payments';
import { applyCredit, attachReferral, summary as referralSummary } from '../services/referral';
import {
  addMenuImage, decodeImageDataUrl, deleteMenuImage, findMenuImage, listMenuImages, reorderMenuImages,
} from '../services/menu';
import { customerStats, listCustomers, listWithdrawals } from '../services/customers';
import {
  findTicket, normalizeCode, offerWording, parseExpiryDays, parsePercent, readSettings, redeemTicket, resetTicket,
} from '../services/offers';
import { wordsFor, worldForRow } from '../../../shared/worlds';
import { getStorage, storageStatus } from '../services/storage';
import { resolveUpiPayeeName, resolveUpiVpa } from '../services/payments/upi';
import { notify, notifyAdmins } from '../services/notifications';
import { env } from '../env';

const RANGES: RangeKey[] = ['7d', '30d', '90d', '12m'];

export function businessRouter(db: Db): Router {
  const router = Router();
  router.use(requireAuth);

  /**
   * The counter screen: one code, the person it belongs to, and whether it can be used.
   *
   * A code is only unique inside a business, so a lookup returns every business holding it and this
   * guard picks the one the signed-in person may see. Nothing is disclosed before that check: a code
   * that exists at another business answers exactly like a code that does not exist.
   */
  function ticketFor(req: any, code: string) {
    const normalized = normalizeCode(code);
    if (normalized.length !== 6) throw notFound('No ticket has that code.');
    for (const candidate of findTicket(db, normalized)) {
      if (getBusinessAccess(db, candidate.business.id as string, req.user)) return candidate;
    }
    throw notFound('No ticket has that code.');
  }

  function ticketPayload(found: ReturnType<typeof ticketFor>) {
    const c = found.customer;
    return {
      code: found.ticket.code,
      state: found.ticket.state,
      percent: found.ticket.percent,
      issuedAt: found.ticket.issuedAt,
      expiresAt: found.ticket.expiresAt,
      redeemedAt: found.ticket.redeemedAt,
      business: { id: found.business.id, name: found.business.name },
      customer: {
        id: c.id,
        name: c.full_name,
        // The number the code belongs to. The shop reads it off the screen and compares it with the
        // phone in the customer's hand, which is what makes a forwarded code useless in practice.
        phone: c.phone_e164,
        phoneRaw: c.phone_raw,
      },
    };
  }

  router.get('/redeem', asyncHandler((req, res) => {
    res.json({ ticket: ticketPayload(ticketFor(req, String(req.query.code || ''))) });
  }));

  router.post('/redeem', asyncHandler((req, res) => {
    const code = String((req.body?.code ?? '') as string);
    const found = ticketFor(req, code);
    const ticket = redeemTicket(db, {
      businessId: found.business.id as string,
      customerId: found.customer.id as string,
      now: nowIso(),
    });
    audit(db, {
      actorId: req.user!.id, actorEmail: req.user!.email, action: 'offer.redeemed', entityType: 'customer',
      entityId: found.customer.id as string, businessId: found.business.id as string, metadata: { code: found.ticket.code },
    });
    res.json({ ticket: { ...ticketPayload(found), ...ticket, customer: ticketPayload(found).customer, business: ticketPayload(found).business } });
  }));

  /**
   * The owner's reset. It clears the ticket so this number can be given a new one next month, and it
   * is deliberately the only way a used code ever comes back.
   */
  router.post('/redeem/reset', asyncHandler((req, res) => {
    const found = ticketFor(req, String((req.body?.code ?? '') as string));
    resetTicket(db, {
      businessId: found.business.id as string,
      customerId: found.customer.id as string,
      now: nowIso(),
    });
    audit(db, {
      actorId: req.user!.id, actorEmail: req.user!.email, action: 'offer.reset', entityType: 'customer',
      entityId: found.customer.id as string, businessId: found.business.id as string, metadata: { code: found.ticket.code },
    });
    res.json({ ok: true });
  }));


  const entitled = (req: any, res: any, next: any) => {
    const { business } = businessAccess(req);
    if (business.status === 'suspended') return next(forbidden('This business is suspended. Contact support.'));
    const ent = refreshEntitlement(db, business.id);
    if (!ent.entitled) {
      return next(
        new AppError(
          403,
          'subscription_required',
          'Your trial or subscription has ended. Renew to unlock the dashboard.',
          { status: ent.status },
        ),
      );
    }
    next();
  };

  const detail = (businessId: string) => {
    const business = db.get('SELECT * FROM businesses WHERE id = ?', [businessId])!;
    const qr = db.get('SELECT code, status, created_at FROM qr_codes WHERE business_id = ?', [businessId]);
    const page = db.get('SELECT * FROM landing_pages WHERE business_id = ?', [businessId]);
    const destinations = db.all('SELECT * FROM destinations WHERE business_id = ? ORDER BY position, created_at', [businessId]);
    const entitlement = refreshEntitlement(db, businessId);
    const order = db.get('SELECT * FROM card_orders WHERE business_id = ? ORDER BY created_at DESC LIMIT 1', [businessId]);
    const menuImages = listMenuImages(db, businessId);
    return {
      business: {
        id: business.id, name: business.name, slug: business.slug, category: business.category,
        description: business.description, logoUrl: business.logo_url, address: business.address, phone: business.phone,
        websiteUrl: business.website_url, instagramUrl: business.instagram_url, facebookUrl: business.facebook_url,
        youtubeUrl: business.youtube_url, whatsappNumber: business.whatsapp_number,
        googleReviewUrl: business.google_review_url, menuUrl: business.menu_url, status: business.status,
        coverImageUrl: business.cover_image_url, mapsUrl: business.maps_url, themeAccent: business.theme_accent ?? null,
        themeWorld: business.theme_world ?? null,
        dishCount: business.dish_count ?? null, foundedYear: business.founded_year ?? null,
        openingHours: business.opening_hours ? JSON.parse(business.opening_hours as string) : null,
        published: Number(business.published) === 1, isDemo: Number(business.is_demo) === 1,
        createdAt: business.created_at, updatedAt: business.updated_at,
      },
      qr: qr ? { code: qr.code, status: qr.status, url: qrUrl(qr.code as string), createdAt: qr.created_at } : null,
      page: page
        ? { slug: page.slug, headline: page.headline, subheadline: page.subheadline, published: Number(page.published) === 1, publishedAt: page.published_at }
        : null,
      destinations: destinations.map((d) => ({
        id: d.id, kind: d.kind, label: d.label, url: d.url, position: d.position, enabled: Number(d.enabled) === 1,
      })),
      entitlement,
      menuImages,
      // Owner-set reason to leave a number. Off by default, and off is what every business had
      // before this existed.
      captureOffer: {
        ...readSettings(business),
        preview: offerWording(business.name as string, readSettings(business).percent, wordsFor(worldForRow(business)).offer).text,
      },
      cardOrder: order
        ? {
            id: order.id, status: order.status, createdAt: order.created_at, trackingCarrier: order.tracking_carrier,
            trackingNumber: order.tracking_number, city: order.city, pincode: order.pincode,
          }
        : null,
    };
  };

  router.get('/', asyncHandler((req, res) => {
    const rows = db.all(
      `SELECT b.* FROM businesses b JOIN memberships m ON m.business_id = b.id
        WHERE m.profile_id = ? ORDER BY b.created_at`,
      [req.user!.id],
    );
    res.json({
      businesses: rows.map((b) => ({ ...businessSummary(db, b), entitlement: refreshEntitlement(db, b.id as string) })),
    });
  }));

  router.post('/', asyncHandler((req, res) => {
    const input = businessInputSchema.parse(req.body);
    assertUniqueName(db, req.user!.id, input.name);
    const business = createBusiness(db, { ownerId: req.user!.id, ...input });
    const referralCode = typeof req.body?.referralCode === 'string' ? req.body.referralCode : null;
    attachReferral(db, business.id as string, referralCode, req.user!.email);
    audit(db, {
      actorId: req.user!.id, actorEmail: req.user!.email, action: 'business.created', entityType: 'business',
      entityId: business.id as string, businessId: business.id as string, metadata: { name: input.name, category: input.category },
    });
    res.status(201).json(detail(business.id as string));
  }));

  router.get('/:businessId', requireBusiness(db), asyncHandler((req, res) => {
    res.json(detail(req.params.businessId));
  }));

  router.patch('/:businessId', requireBusiness(db), entitled, asyncHandler((req, res) => {
    const access = businessAccess(req);
    const input = businessInputSchema.partial().parse(req.body);
    if (input.name) assertUniqueName(db, access.business.owner_id as string, input.name, req.params.businessId);
    const mapped: Record<string, unknown> = {};
    const map: Record<string, string> = {
      name: 'name', category: 'category', description: 'description', logoUrl: 'logo_url', address: 'address',
      phone: 'phone', websiteUrl: 'website_url', instagramUrl: 'instagram_url', facebookUrl: 'facebook_url',
      youtubeUrl: 'youtube_url', whatsappNumber: 'whatsapp_number', googleReviewUrl: 'google_review_url', menuUrl: 'menu_url',
      coverImageUrl: 'cover_image_url', mapsUrl: 'maps_url', themeAccent: 'theme_accent', themeWorld: 'theme_world', dishCount: 'dish_count', foundedYear: 'founded_year',
    };
    for (const [k, v] of Object.entries(input)) {
      if (map[k]) mapped[map[k]] = v;
    }
    if (input.openingHours !== undefined) {
      mapped.opening_hours = input.openingHours ? JSON.stringify(input.openingHours) : null;
    }
    updateBusiness(db, req.params.businessId, mapped);
    audit(db, {
      actorId: req.user!.id, actorEmail: req.user!.email, action: 'business.updated', entityType: 'business',
      entityId: req.params.businessId, businessId: req.params.businessId, metadata: { fields: Object.keys(mapped) },
    });
    res.json(detail(req.params.businessId));
  }));

  /**
   * The discount a customer gets for leaving their number. Its own endpoint rather than a field on
   * the business form, because it is the one setting a reviewer will want to see change on its own,
   * and because the percent has to be validated rather than passed through as text.
   */
  router.patch('/:businessId/capture-offer', requireBusiness(db), entitled, asyncHandler((req, res) => {
    const input = z
      .object({
        enabled: z.boolean(),
        percent: z.number().int().optional().nullable(),
        expiryDays: z.number().int().optional().nullable(),
      })
      .parse(req.body);
    const business = db.get('SELECT * FROM businesses WHERE id = ?', [req.params.businessId])!;
    const current = readSettings(business);
    const percent = input.percent === undefined || input.percent === null
      ? current.percent
      : parsePercent(input.percent);
    const expiryDays = input.expiryDays === undefined || input.expiryDays === null
      ? current.expiryDays
      : parseExpiryDays(input.expiryDays);
    updateBusiness(db, req.params.businessId, {
      capture_offer_enabled: input.enabled ? 1 : 0,
      capture_offer_percent: percent,
      capture_offer_expiry_days: expiryDays,
    });
    audit(db, {
      actorId: req.user!.id, actorEmail: req.user!.email, action: 'business.capture_offer_updated',
      entityType: 'business', entityId: req.params.businessId, businessId: req.params.businessId,
      metadata: { enabled: input.enabled, percent, expiryDays },
    });
    res.json({
      captureOffer: {
        ...readSettings(db.get('SELECT * FROM businesses WHERE id = ?', [req.params.businessId])),
        preview: offerWording(business.name as string, percent, wordsFor(worldForRow(business)).offer).text,
      },
    });
  }));

  router.post('/:businessId/publish', requireBusiness(db), entitled, asyncHandler((req, res) => {
    const { published } = z.object({ published: z.boolean() }).parse(req.body);
    setPublished(db, req.params.businessId, published);
    audit(db, {
      actorId: req.user!.id, actorEmail: req.user!.email, action: published ? 'page.published' : 'page.unpublished',
      entityType: 'business', entityId: req.params.businessId, businessId: req.params.businessId,
    });
    res.json(detail(req.params.businessId));
  }));

  router.get('/:businessId/qr', requireBusiness(db), asyncHandler(async (req, res) => {
    const qr = db.get('SELECT * FROM qr_codes WHERE business_id = ?', [req.params.businessId]);
    if (!qr) throw notFound('This business has no QR code yet.');
    const url = qrUrl(qr.code as string);
    res.json({
      code: qr.code, status: qr.status, url, dataUrl: await qrDataUrl(url, 512), createdAt: qr.created_at,
      downloads: {
        png: `/api/businesses/${req.params.businessId}/qr.png`,
        svg: `/api/businesses/${req.params.businessId}/qr.svg`,
        pdf: `/api/businesses/${req.params.businessId}/qr.pdf`,
      },
    });
  }));

  router.get('/:businessId/qr.png', requireBusiness(db), asyncHandler(async (req, res) => {
    const qr = db.get('SELECT * FROM qr_codes WHERE business_id = ?', [req.params.businessId]);
    if (!qr) throw notFound('This business has no QR code yet.');
    const buffer = await qrPng(qrUrl(qr.code as string), 1600);
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Content-Disposition', `attachment; filename="tapgrow-${qr.code}.png"`);
    res.send(buffer);
  }));

  router.get('/:businessId/qr.svg', requireBusiness(db), asyncHandler(async (req, res) => {
    const qr = db.get('SELECT * FROM qr_codes WHERE business_id = ?', [req.params.businessId]);
    if (!qr) throw notFound('This business has no QR code yet.');
    const svg = await qrSvg(qrUrl(qr.code as string));
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Content-Disposition', `attachment; filename="tapgrow-${qr.code}.svg"`);
    res.send(svg);
  }));

  router.get('/:businessId/qr.pdf', requireBusiness(db), asyncHandler(async (req, res) => {
    const qr = db.get('SELECT * FROM qr_codes WHERE business_id = ?', [req.params.businessId]);
    const business = db.get('SELECT * FROM businesses WHERE id = ?', [req.params.businessId]);
    if (!qr || !business) throw notFound('This business has no QR code yet.');
    const pdf = await cardArtworkPdf({
      businessName: business.name as string, category: business.category as string,
      code: qr.code as string, publicUrl: qrUrl(qr.code as string),
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="tapgrow-${qr.code}.pdf"`);
    res.send(pdf);
  }));

  router.get('/:businessId/overview', requireBusiness(db), asyncHandler((req, res) => {
    res.json(overview(db, req.params.businessId));
  }));

  router.get('/:businessId/analytics', requireBusiness(db), asyncHandler((req, res) => {
    const range = String(req.query.range || '30d') as RangeKey;
    if (!RANGES.includes(range)) throw badRequest('Unknown range. Use 7d, 30d, 90d or 12m.');
    res.json(analytics(db, req.params.businessId, range));
  }));

  router.get('/:businessId/destinations', requireBusiness(db), asyncHandler((req, res) => {
    res.json({ destinations: detail(req.params.businessId).destinations });
  }));

  router.post('/:businessId/destinations', requireBusiness(db), entitled, asyncHandler((req, res) => {
    const input = destinationSchema.parse(req.body);
    let url = input.url;
    if (input.kind === 'phone') {
      if (!/^tel:\+?\d{7,15}$/.test(url)) throw badRequest('Phone destinations must be a tel: link.');
    } else if (input.kind === 'whatsapp') {
      if (!/^https:\/\/wa\.me\/\d{7,15}/.test(url)) throw badRequest('WhatsApp destinations must be a wa.me link.');
    } else {
      url = externalUrl.parse(url);
    }
    const now = nowIso();
    const id = uuid();
    db.run(
      `INSERT INTO destinations (id, business_id, kind, label, url, position, enabled, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, req.params.businessId, input.kind, input.label, url, input.position, input.enabled ? 1 : 0, now, now],
    );
    audit(db, {
      actorId: req.user!.id, actorEmail: req.user!.email, action: 'destination.created', entityType: 'destination',
      entityId: id, businessId: req.params.businessId, metadata: { kind: input.kind },
    });
    res.status(201).json({ destination: { id, ...input, url } });
  }));

  router.patch('/:businessId/destinations/:destinationId', requireBusiness(db), entitled, asyncHandler((req, res) => {
    const existing = db.get('SELECT * FROM destinations WHERE id = ? AND business_id = ?', [
      req.params.destinationId, req.params.businessId,
    ]);
    if (!existing) throw notFound('Destination not found for this business.');
    const input = destinationSchema.partial().parse(req.body);
    let url = input.url;
    if (url && input.kind !== 'phone' && existing.kind !== 'phone') url = externalUrl.parse(url);
    const sets: string[] = [];
    const params: unknown[] = [];
    for (const [k, v] of Object.entries(input)) {
      if (v === undefined) continue;
      sets.push(`${k} = ?`);
      params.push(k === 'enabled' ? (v ? 1 : 0) : v);
    }
    if (url) {
      sets.push('url = ?');
      params.push(url);
    }
    if (!sets.length) {
      res.json({ destination: existing });
      return;
    }
    sets.push('updated_at = ?');
    params.push(nowIso(), req.params.destinationId);
    db.run(`UPDATE destinations SET ${sets.join(', ')} WHERE id = ?`, params as any[]);
    audit(db, {
      actorId: req.user!.id, actorEmail: req.user!.email, action: 'destination.updated', entityType: 'destination',
      entityId: req.params.destinationId, businessId: req.params.businessId,
    });
    res.json({ destination: db.get('SELECT * FROM destinations WHERE id = ?', [req.params.destinationId]) });
  }));

  router.delete('/:businessId/destinations/:destinationId', requireBusiness(db), entitled, asyncHandler((req, res) => {
    const existing = db.get('SELECT * FROM destinations WHERE id = ? AND business_id = ?', [
      req.params.destinationId, req.params.businessId,
    ]);
    if (!existing) throw notFound('Destination not found for this business.');
    db.run('DELETE FROM destinations WHERE id = ?', [req.params.destinationId]);
    audit(db, {
      actorId: req.user!.id, actorEmail: req.user!.email, action: 'destination.deleted', entityType: 'destination',
      entityId: req.params.destinationId, businessId: req.params.businessId, metadata: { kind: existing.kind },
    });
    res.json({ ok: true });
  }));

  router.get('/:businessId/billing', requireBusiness(db), asyncHandler((req, res) => {
    const plan = getPlan(db);
    const sub = getSubscription(db, req.params.businessId);
    const period = nextPeriod(db, req.params.businessId);
    res.json({
      plan: { code: plan.code, name: plan.name, amountPaise: plan.amount_paise, intervalMonths: plan.interval_months, trialDays: plan.trial_days },
      subscription: sub
        ? {
            id: sub.id, status: sub.status, trialStartedAt: sub.trial_started_at, trialEndsAt: sub.trial_ends_at,
            currentPeriodStart: sub.current_period_start, currentPeriodEnd: sub.current_period_end, canceledAt: sub.canceled_at,
          }
        : null,
      entitlement: refreshEntitlement(db, req.params.businessId),
      nextPeriod: period,
      payments: listPayments(db, req.params.businessId).map((p) => ({
        id: p.id, status: p.status, amountPaise: p.amount_paise, provider: p.provider, upiReference: p.upi_reference,
        upiVpa: p.upi_vpa, invoiceNo: p.invoice_no, periodStart: p.period_start, periodEnd: p.period_end,
        createdAt: p.created_at, verifiedAt: p.verified_at, note: p.note,
      })),
      upi: { configured: Boolean(resolveUpiVpa(db)), payeeName: resolveUpiPayeeName(db) },
    });
  }));

  router.post('/:businessId/billing/trial', requireBusiness(db), asyncHandler((req, res) => {
    const entitlement = startTrial(db, req.params.businessId, req.user!.id, req.user!.email);
    notify(db, {
      profileId: req.user!.id, businessId: req.params.businessId, kind: 'trial_started',
      title: 'Your 7-day free trial has started', body: 'Every feature is unlocked for 7 days.',
    });
    res.status(201).json({ entitlement });
  }));

  router.post('/:businessId/billing/intent', requireBusiness(db), asyncHandler(async (req, res) => {
    const access = businessAccess(req);
    const plan = getPlan(db);
    const period = nextPeriod(db, req.params.businessId);
    const provider = getPaymentProvider('upi');
    const payeeVpa = resolveUpiVpa(db);
    const intent = await provider.createIntent({
      amountPaise: period.amountPaise,
      businessName: access.business.name as string,
      businessCode: access.business.slug as string,
      periodStart: period.start,
      periodEnd: period.end,
      payeeVpa,
      payeeName: resolveUpiPayeeName(db),
    });
    const intentId = uuid();
    db.run(
      `INSERT INTO payment_intents (id, business_id, profile_id, provider, amount_paise, period_start, period_end,
          upi_vpa, txn_ref, note, uri, created_at)
       VALUES (?, ?, ?, 'upi', ?, ?, ?, ?, ?, ?, ?, ?)`,
      [intentId, req.params.businessId, req.user!.id, intent.amountPaise, period.start, period.end,
        payeeVpa, intent.reference, intent.note, String((intent.payload as any).uri ?? ''), nowIso()],
    );
    audit(db, {
      actorId: req.user!.id, actorEmail: req.user!.email, action: 'payment.intent_created', entityType: 'business',
      entityId: req.params.businessId, businessId: req.params.businessId,
      metadata: { provider: intent.provider, txnRef: intent.reference, amountPaise: intent.amountPaise },
    });
    res.json({ intent: { ...intent, id: intentId, plan: { amountPaise: plan.amount_paise } }, period });
  }));

  router.post('/:businessId/billing/payments', requireBusiness(db), asyncHandler((req, res) => {
    const input = z
      .object({
        upiReference: upiReferenceSchema,
        intentId: z.string().uuid().optional().nullable(),
        note: z.string().trim().max(300).optional().nullable(),
      })
      .parse(req.body);
    const payment = submitPayment(db, {
      businessId: req.params.businessId, actorId: req.user!.id, actorEmail: req.user!.email,
      upiReference: input.upiReference, intentId: input.intentId ?? null,
      upiVpa: resolveUpiVpa(db), note: input.note ?? null,
    });
    notifyAdmins(db, {
      businessId: req.params.businessId, kind: 'payment_submitted',
      title: 'A UPI payment needs verification',
      body: `Reference ${payment.upi_reference} submitted for business ${payment.business_id}.`,
    });
    res.status(201).json({
      payment: {
        id: payment.id, status: payment.status, upiReference: payment.upi_reference,
        amountPaise: payment.amount_paise, upiVpa: payment.upi_vpa,
      },
      message: 'Reference received. An administrator checks it against the UPI account and unlocks the paid month.',
    });
  }));

  router.post('/:businessId/billing/cancel', requireBusiness(db), asyncHandler((req, res) => {
    const entitlement = cancelSubscription(db, req.params.businessId, req.user!.id, req.user!.email);
    res.json({ entitlement });
  }));

  router.get('/:businessId/billing/invoices/:paymentId.pdf', requireBusiness(db), asyncHandler(async (req, res) => {
    const payment = db.get('SELECT * FROM payments WHERE id = ? AND business_id = ?', [
      req.params.paymentId, req.params.businessId,
    ]);
    if (!payment) throw notFound('Payment not found for this business.');
    if (payment.status !== 'verified') throw badRequest('A receipt exists only for a verified payment.');
    const business = db.get('SELECT * FROM businesses WHERE id = ?', [req.params.businessId])!;
    const pdf = await invoicePdf({
      invoiceNo: (payment.invoice_no as string) || (payment.id as string),
      issuedAt: (payment.verified_at as string) || (payment.created_at as string),
      businessName: business.name as string,
      businessAddress: business.address as string,
      periodStart: payment.period_start as string,
      periodEnd: payment.period_end as string,
      amountPaise: Number(payment.amount_paise),
      reference: (payment.upi_reference as string) || (payment.txn_ref as string) || '-',
      method: payment.provider === 'manual' ? 'Manual (recorded by TapGrow)' : 'UPI',
      paidToUpiVpa: (payment.upi_vpa as string) || '',
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${payment.invoice_no || 'tapgrow-receipt'}.pdf"`);
    res.send(pdf);
  }));

  router.get('/:businessId/card-orders', requireBusiness(db), asyncHandler((req, res) => {
    const orders = db.all('SELECT * FROM card_orders WHERE business_id = ? ORDER BY created_at DESC', [req.params.businessId]);
    res.json({
      orders: orders.map((o) => ({
        id: o.id, status: o.status, recipientName: o.recipient_name, phone: o.phone, addressLine1: o.address_line1,
        addressLine2: o.address_line2, city: o.city, state: o.state, pincode: o.pincode,
        trackingCarrier: o.tracking_carrier, trackingNumber: o.tracking_number, createdAt: o.created_at,
        dispatchedAt: o.dispatched_at, deliveredAt: o.delivered_at,
      })),
    });
  }));

  router.post('/:businessId/card-orders', requireBusiness(db), entitled, asyncHandler((req, res) => {
    const input = cardOrderSchema.parse(req.body);
    const open = db.get(
      "SELECT id FROM card_orders WHERE business_id = ? AND status NOT IN ('delivered','canceled')",
      [req.params.businessId],
    );
    if (open) throw conflict('A card order for this business is already in progress.');
    const qr = db.get('SELECT * FROM qr_codes WHERE business_id = ?', [req.params.businessId]);
    if (!qr) throw notFound('Generate the QR before ordering a card.');
    const now = nowIso();
    const id = uuid();
    db.run(
      `INSERT INTO card_orders (id, business_id, status, recipient_name, phone, address_line1, address_line2, city, state, pincode, notes, created_at, updated_at)
       VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, req.params.businessId, input.recipientName, input.phone, input.addressLine1, input.addressLine2 ?? null,
        input.city, input.state, input.pincode, input.notes ?? null, now, now],
    );
    db.run(
      `INSERT INTO card_order_items (id, order_id, business_id, qr_code_id, quantity, artwork_version, created_at)
       VALUES (?, ?, ?, ?, 1, 1, ?)`,
      [uuid(), id, req.params.businessId, qr.id, now],
    );
    audit(db, {
      actorId: req.user!.id, actorEmail: req.user!.email, action: 'card_order.created', entityType: 'card_order',
      entityId: id, businessId: req.params.businessId, metadata: { city: input.city, pincode: input.pincode },
    });
    notifyAdmins(db, {
      businessId: req.params.businessId, kind: 'card_order_created', title: 'A physical card order needs handling',
    });
    res.status(201).json({ order: db.get('SELECT * FROM card_orders WHERE id = ?', [id]) });
  }));

  router.get('/:businessId/menu-images', requireBusiness(db), asyncHandler((req, res) => {
    res.json({ menuImages: listMenuImages(db, req.params.businessId) });
  }));

  /**
   * One photo per request. The page resizes before it uploads, so the body stays under the JSON
   * limit even from a phone camera, and the bytes are checked to be a real image, not just a
   * plausible data URL.
   */
  router.post('/:businessId/menu-images', requireBusiness(db), entitled, asyncHandler(async (req, res) => {
    const input = z
      .object({
        dataUrl: z.string().min(40),
        width: z.number().int().min(1).max(10000).optional().nullable(),
        height: z.number().int().min(1).max(10000).optional().nullable(),
      })
      .parse(req.body);
    const decoded = decodeImageDataUrl(input.dataUrl);
    const stored = await getStorage().put({
      buffer: decoded.buffer, contentType: decoded.contentType, ext: decoded.ext, prefix: 'menu',
    });
    const image = addMenuImage(db, {
      businessId: req.params.businessId,
      profileId: req.user!.id,
      stored,
      width: input.width ?? null,
      height: input.height ?? null,
      contentType: decoded.contentType,
    });
    audit(db, {
      actorId: req.user!.id, actorEmail: req.user!.email, action: 'menu_image.added', entityType: 'menu_image',
      entityId: image.id, businessId: req.params.businessId,
      metadata: { bytes: image.bytes, backend: stored.backend, position: image.position },
    });
    res.status(201).json({ image, menuImages: listMenuImages(db, req.params.businessId), storage: storageStatus() });
  }));

  router.patch('/:businessId/menu-images/order', requireBusiness(db), entitled, asyncHandler((req, res) => {
    const { ids } = z.object({ ids: z.array(z.string()).min(1).max(24) }).parse(req.body);
    const images = reorderMenuImages(db, req.params.businessId, ids);
    audit(db, {
      actorId: req.user!.id, actorEmail: req.user!.email, action: 'menu_image.reordered', entityType: 'menu_image',
      entityId: req.params.businessId, businessId: req.params.businessId, metadata: { order: ids },
    });
    res.json({ menuImages: images });
  }));

  router.delete('/:businessId/menu-images/:imageId', requireBusiness(db), entitled, asyncHandler(async (req, res) => {
    const row = findMenuImage(db, req.params.businessId, req.params.imageId);
    if (!row) throw notFound('That photo is not on this page.');
    const removed = deleteMenuImage(db, req.params.businessId, req.params.imageId);
    try {
      await getStorage().remove(row.storage_key as string);
    } catch {
      // The row is gone, so the page no longer shows it. A leftover object in the bucket is
      // reported in the log rather than failing the request the owner already completed.
      console.error(`[menu] stored object ${row.storage_key} could not be removed`);
    }
    audit(db, {
      actorId: req.user!.id, actorEmail: req.user!.email, action: 'menu_image.removed', entityType: 'menu_image',
      entityId: req.params.imageId, businessId: req.params.businessId, metadata: { key: removed?.storage_key },
    });
    res.json({ ok: true, menuImages: listMenuImages(db, req.params.businessId) });
  }));

  /**
   * The owner's own customer list. The business comes from the path and the membership guard, never
   * from a query parameter, so an owner cannot ask for another business's rows or totals.
   */
  router.get('/:businessId/customers', requireBusiness(db), asyncHandler((req, res) => {
    const consent = String(req.query.consent || 'all');
    if (!['all', 'whatsapp', 'sms', 'none', 'removed'].includes(consent)) throw badRequest('Unknown consent filter.');
    const month = req.query.birthdayMonth ? Number(req.query.birthdayMonth) : null;
    if (month !== null && (!Number.isInteger(month) || month < 1 || month > 12)) throw badRequest('Birthday month must be 1 to 12.');
    const page = listCustomers(db, {
      businessId: req.params.businessId,
      q: req.query.q ? String(req.query.q).trim().slice(0, 80) : undefined,
      consent: consent as 'all' | 'whatsapp' | 'sms' | 'none' | 'removed',
      birthdayMonth: month,
      limit: req.query.limit ? Number(req.query.limit) : 50,
      offset: req.query.offset ? Number(req.query.offset) : 0,
    });
    res.json({ ...page, count: page.customers.length, stats: customerStats(db, req.params.businessId) });
  }));

  /** Who asked to stop, so a rise in removals is something the owner can see and question. */
  router.get('/:businessId/customers/withdrawals', requireBusiness(db), asyncHandler((req, res) => {
    res.json({ withdrawals: listWithdrawals(db, req.params.businessId, 100) });
  }));

  router.get('/:businessId/referrals', requireBusiness(db), asyncHandler((req, res) => {
    res.json(referralSummary(db, req.params.businessId));
  }));

  router.post('/:businessId/referrals/apply-credit', requireBusiness(db), entitled, asyncHandler((req, res) => {
    const result = applyCredit(db, req.params.businessId);
    if (!result.monthsAdded) throw badRequest('There is no credit to apply yet.');
    audit(db, {
      actorId: req.user!.id, actorEmail: req.user!.email, action: 'referral.credit_applied', entityType: 'business',
      entityId: req.params.businessId, businessId: req.params.businessId, metadata: { months: result.monthsAdded },
    });
    res.json({ ok: true, monthsAdded: result.monthsAdded, entitlement: refreshEntitlement(db, req.params.businessId) });
  }));

  router.get('/:businessId/feedback', requireBusiness(db), asyncHandler((req, res) => {
    const rows = db.all('SELECT * FROM feedback WHERE business_id = ? ORDER BY created_at DESC LIMIT 200', [req.params.businessId]);
    res.json({
      feedback: rows.map((f) => ({
        id: f.id, name: f.name, phone: f.phone, rating: f.rating, message: f.message, status: f.status, createdAt: f.created_at,
        replies: db.all('SELECT body, created_at FROM feedback_replies WHERE feedback_id = ? ORDER BY created_at', [f.id]),
      })),
    });
  }));

  router.patch('/:businessId/feedback/:feedbackId', requireBusiness(db), asyncHandler((req, res) => {
    const { status } = z.object({ status: z.enum(['new', 'read', 'resolved']) }).parse(req.body);
    const row = db.get('SELECT id FROM feedback WHERE id = ? AND business_id = ?', [req.params.feedbackId, req.params.businessId]);
    if (!row) throw notFound('Feedback not found for this business.');
    db.run('UPDATE feedback SET status = ? WHERE id = ?', [status, req.params.feedbackId]);
    res.json({ ok: true, status });
  }));

  router.post('/:businessId/feedback/:feedbackId/replies', requireBusiness(db), asyncHandler((req, res) => {
    const { body } = z.object({ body: z.string().trim().min(1).max(1000) }).parse(req.body);
    const row = db.get('SELECT id FROM feedback WHERE id = ? AND business_id = ?', [req.params.feedbackId, req.params.businessId]);
    if (!row) throw notFound('Feedback not found for this business.');
    db.run('INSERT INTO feedback_replies (id, feedback_id, profile_id, body, created_at) VALUES (?,?,?,?,?)', [
      uuid(), req.params.feedbackId, req.user!.id, body, nowIso(),
    ]);
    res.status(201).json({ ok: true });
  }));

  router.get('/:businessId/tickets', requireBusiness(db), asyncHandler((req, res) => {
    const tickets = db.all('SELECT * FROM support_tickets WHERE business_id = ? ORDER BY created_at DESC', [req.params.businessId]);
    res.json({
      tickets: tickets.map((t) => ({
        id: t.id, subject: t.subject, message: t.message, status: t.status, priority: t.priority, createdAt: t.created_at,
        replies: db.all('SELECT body, is_admin, created_at FROM support_ticket_replies WHERE ticket_id = ? ORDER BY created_at', [t.id]),
      })),
    });
  }));

  router.post('/:businessId/tickets', requireBusiness(db), asyncHandler((req, res) => {
    const input = z
      .object({
        subject: z.string().trim().min(3).max(140),
        message: z.string().trim().min(5).max(2000),
        priority: z.enum(['low', 'normal', 'high']).optional(),
      })
      .parse(req.body);
    const id = uuid();
    const now = nowIso();
    db.run(
      `INSERT INTO support_tickets (id, business_id, profile_id, subject, message, status, priority, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'open', ?, ?, ?)`,
      [id, req.params.businessId, req.user!.id, input.subject, input.message, input.priority ?? 'normal', now, now],
    );
    notifyAdmins(db, { businessId: req.params.businessId, kind: 'ticket_created', title: `New support ticket: ${input.subject}` });
    res.status(201).json({ ticket: { id, ...input, status: 'open' } });
  }));

  return router;
}
