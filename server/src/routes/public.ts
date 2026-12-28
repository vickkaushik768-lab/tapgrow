import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import type { Db } from '../db';
import { asyncHandler } from '../lib/http';
import { badRequest, notConfigured, notFound } from '../lib/errors';
import { nowIso, uuid } from '../lib/ids';
import { deviceCategory, osFamily } from '../services/analytics';
import { getPlan } from '../services/subscription';
import { publicWriteRateLimit } from '../lib/ratelimit';
import { CATEGORY_LABELS, type Category } from '../lib/validate';
import { mapsLink } from '../services/business';
import { env } from '../env';
import { qrDataUrl, qrPng, qrUrl } from '../services/qr';
import { consentPolicy } from '../services/consent';
import { allowCapture, allowWithdrawal, captureCustomer, withdrawCustomer } from '../services/customers';
import { notify } from '../services/notifications';
import { pushSnapshotNow } from '../services/dbSync';
import { storageStatus } from '../services/storage';
import { visitorHash } from '../lib/privacy';
import { recordReferralVisit } from '../services/referral';
import { listMenuImages } from '../services/menu';
import { findTicket, normalizeCode, offerCard, readExpiryDays, readOffer } from '../services/offers';

function landingPayload(db: Db, businessId: string, isDemo: boolean) {
  const business = db.get('SELECT * FROM businesses WHERE id = ?', [businessId])!;
  const page = db.get('SELECT * FROM landing_pages WHERE business_id = ?', [businessId]);
  const destinations = db.all(
    'SELECT id, kind, label, url FROM destinations WHERE business_id = ? AND enabled = 1 ORDER BY position, created_at',
    [businessId],
  );
  return {
    business: {
      id: business.id,
      name: business.name,
      slug: business.slug,
      category: business.category,
      categoryLabel: CATEGORY_LABELS[business.category as Category] ?? 'Local business',
      description: business.description,
      logoUrl: business.logo_url,
      address: business.address,
      phone: business.phone,
      isDemo,
      // The owner's own accent, or null to derive it from the cover photograph.
      themeAccent: business.theme_accent ?? null,
      // The world they chose, or null for the one their category starts on.
      themeWorld: business.theme_world ?? null,
      // Facts about the shop, or null so the page shows what it knows instead.
      dishCount: business.dish_count ?? null,
      foundedYear: business.founded_year ?? null,
    },
    page: page ? { headline: page.headline, subheadline: page.subheadline, theme: page.theme } : null,
    destinations: destinations.map((d) => ({ id: d.id, kind: d.kind, label: d.label, url: d.url })),
    coverImageUrl: business.cover_image_url ?? null,
    // A menu is photographed, not linked: the page shows these in the owner's order.
    menuImages: listMenuImages(db, businessId),
    mapsUrl: mapsLink(business.address as string, business.maps_url as string),
    openingHours: business.opening_hours ? JSON.parse(business.opening_hours as string) : null,
    // Null when the owner has the offer switched off, which is the default: the card then renders
    // exactly as it did before offers existed.
    captureOffer: (() => {
      const offer = readOffer(business);
      return offer ? offerCard(offer) : null;
    })(),
    feedbackEnabled: true,
    published: page ? Number(page.published) === 1 : false,
  };
}

/** GET /q/:code - QR resolution: record a privacy-safe scan, then redirect to the business page. */
export function qrResolveHandler(db: Db) {
  return (req: Request, res: Response, _next: NextFunction) => {
    const qr = db.get('SELECT * FROM qr_codes WHERE code = ?', [req.params.code]);
    if (!qr || qr.status !== 'active') {
      res.redirect(302, '/qr-not-found');
      return;
    }
    const business = db.get('SELECT * FROM businesses WHERE id = ?', [qr.business_id]);
    const page = db.get('SELECT slug, published FROM landing_pages WHERE business_id = ?', [qr.business_id]);
    if (!business || business.status === 'suspended' || !page) {
      res.redirect(302, '/qr-not-found');
      return;
    }
    const ua = String(req.headers['user-agent'] || '');
    const scanId = uuid();
    const referredBy = typeof req.query.ref === 'string' ? req.query.ref.trim().toUpperCase().slice(0, 16) : null;
    db.run(
      `INSERT INTO scan_events (id, business_id, qr_code_id, occurred_at, device_category, os_family, country_code, source, visitor_hash, referred_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'qr', ?, ?)`,
      [scanId, business.id, qr.id, nowIso(), deviceCategory(ua), osFamily(ua), null,
        visitorHash(req.ip, ua), referredBy || null],
    );
    res.redirect(302, `/b/${page.slug}?s=${scanId}`);
  };
}

export function publicRouter(db: Db): Router {
  const router = Router();

  router.get('/site', asyncHandler((_req, res) => {
    const plan = getPlan(db);
    const demo = db.get(
      'SELECT b.id, l.slug FROM businesses b JOIN landing_pages l ON l.business_id = b.id WHERE b.is_demo = 1 ORDER BY b.created_at LIMIT 1',
    );
    const support = db.get("SELECT value FROM platform_settings WHERE key = 'support_email'");
    res.json({
      plan: { name: plan.name, amountPaise: plan.amount_paise, intervalMonths: plan.interval_months, trialDays: plan.trial_days },
      demoSlug: demo?.slug ?? null,
      supportEmail: (support?.value as string) || 'support@tapgrow.in',
      // Render sets RENDER_GIT_COMMIT on every deploy: the web build is identified by it.
      build: (process.env.RENDER_GIT_COMMIT || '').slice(0, 7) || null,
      upiConfigured: Boolean(env.upiVpa),
      storage: storageStatus(),
    });
  }));

  router.get('/demo', asyncHandler((_req, res) => {
    const demo = db.get('SELECT id FROM businesses WHERE is_demo = 1 ORDER BY created_at LIMIT 1');
    if (!demo) throw notFound('No demo business is configured.');
    const payload = landingPayload(db, demo.id as string, true);
    const qr = db.get('SELECT code FROM qr_codes WHERE business_id = ?', [demo.id]);
    res.json({
      ...payload,
      qrUrl: qr ? `${env.appUrl}/q/${qr.code}` : null,
      sampleAnalytics: {
        note: 'Sample figures for the demo business only. A real business sees only its own counted events.',
        scans14d: Number(
          db.get('SELECT COUNT(*) AS c FROM scan_events WHERE business_id = ? AND occurred_at >= ?', [
            demo.id, new Date(Date.now() - 14 * 86_400_000).toISOString(),
          ])?.c ?? 0,
        ),
      },
    });
  }));

  /** The demo QR image for the marketing pages. Rendered without recording a scan. */
  router.get('/demo/qr.png', asyncHandler(async (_req, res) => {
    const demo = db.get('SELECT id FROM businesses WHERE is_demo = 1 ORDER BY created_at LIMIT 1');
    if (!demo) throw notFound('No demo business is configured.');
    const qr = db.get('SELECT code FROM qr_codes WHERE business_id = ?', [demo.id]);
    if (!qr) throw notFound('No demo QR is configured.');
    const png = await qrPng(qrUrl(qr.code as string), 720);
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(png);
  }));

  router.get('/b/:slug', asyncHandler((req, res) => {
    const page = db.get('SELECT * FROM landing_pages WHERE slug = ?', [req.params.slug]);
    if (!page) throw notFound('That page does not exist.');
    const business = db.get('SELECT * FROM businesses WHERE id = ?', [page.business_id]);
    if (!business) throw notFound('That page does not exist.');
    if (business.status === 'suspended') throw notFound('That page is not available.');
    if (Number(page.published) !== 1 && Number(business.is_demo) !== 1) throw notFound('That page is not published yet.');
    res.json(landingPayload(db, business.id as string, Number(business.is_demo) === 1));
  }));

  router.post('/events', publicWriteRateLimit, asyncHandler((req, res) => {
    const input = z
      .object({
        slug: z.string().trim().min(1).max(80),
        destinationId: z.string().uuid().optional().nullable(),
        kind: z.string().trim().min(1).max(40),
        scanId: z.string().trim().max(64).optional().nullable(),
      })
      .parse(req.body);
    const page = db.get('SELECT business_id FROM landing_pages WHERE slug = ?', [input.slug]);
    if (!page) {
      res.status(202).json({ ok: true, recorded: false });
      return;
    }
    const destination = input.destinationId
      ? db.get('SELECT id, kind FROM destinations WHERE id = ? AND business_id = ?', [input.destinationId, page.business_id])
      : null;
    // Only a real scan id is stored: the column is UUID on the Postgres target, and a stray query
    // parameter should never fail a customer's click.
    const scanId = input.scanId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.scanId)
      ? input.scanId
      : null;
    db.run(
      `INSERT INTO click_events (id, business_id, destination_id, kind, occurred_at, device_category, scan_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        uuid(), page.business_id, destination?.id ?? null, destination?.kind ?? input.kind, nowIso(),
        deviceCategory(String(req.headers['user-agent'] || '')), scanId,
      ],
    );
    res.status(202).json({ ok: true, recorded: true });
  }));

  /**
   * The consent wording and its version, served to the page so the text a customer reads is the
   * same text the server stores. The page keeps no copy of its own.
   */
  router.get('/consent', asyncHandler((_req, res) => {
    res.json(consentPolicy());
  }));

  /**
   * A customer leaves their details on a business's public page. The number is captured, not
   * subscribed: marketing eligibility comes only from a ticked box, and the exact wording the
   * customer saw is recorded with it.
   */
  router.post('/customers', publicWriteRateLimit, asyncHandler((req, res) => {
    const input = z
      .object({
        slug: z.string().trim().min(1).max(80),
        fullName: z.string().trim().min(2).max(80),
        phone: z.string().trim().min(7).max(20),
        birthMonth: z.union([z.number().int().min(1).max(12), z.string()]).optional().nullable(),
        birthDay: z.union([z.number().int().min(1).max(31), z.string()]).optional().nullable(),
        consent: z
          .object({ whatsapp: z.boolean().optional(), sms: z.boolean().optional() })
          .optional()
          .nullable(),
        scanId: z.string().trim().max(64).optional().nullable(),
      })
      .parse(req.body);

    if (env.captureRequireOtp) {
      // Never a fake code: with the flag on and no provider configured, the capture is refused
      // and says so, rather than pretending a number was verified.
      throw notConfigured('Phone verification (OTP) is switched on but no OTP provider is configured, so customer capture is paused.');
    }

    const page = db.get('SELECT business_id, published FROM landing_pages WHERE slug = ?', [input.slug]);
    if (!page) throw notFound('That page does not exist.');
    const business = db.get(
      'SELECT id, status, is_demo, name, category, theme_world, capture_offer_enabled, capture_offer_percent FROM businesses WHERE id = ?',
      [page.business_id],
    );
    if (!business || business.status === 'suspended') throw notFound('That page is not available.');
    if (Number(business.is_demo) === 1) throw notFound('That page is a sample and does not collect customer details.');
    if (Number(page.published) !== 1 && Number(business.is_demo) !== 1) throw notFound('That page is not published yet.');

    // The same salted, daily-rotating visitor key the scan events use: never a bare IP hash.
    const caller = visitorHash(req.ip, String(req.headers['user-agent'] || ''));
    if (!allowCapture(business.id as string, input.phone, caller)) {
      throw badRequest('Too many attempts from this number or device. Try again in an hour.');
    }

    const result = captureCustomer(db, {
      businessId: business.id as string,
      landingSlug: input.slug,
      // A scan id from the QR redirect is a UUID; anything else in the query string is ignored
      // rather than allowed to fail the capture.
      scanId: input.scanId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.scanId)
        ? input.scanId
        : null,
      fullName: input.fullName,
      phone: input.phone,
      birthMonth: input.birthMonth ?? null,
      birthDay: input.birthDay ?? null,
      consent: { whatsapp: input.consent?.whatsapp === true, sms: input.consent?.sms === true },
      // The offer live right now, copied into the evidence rows by captureCustomer.
      offer: readOffer(business),
      expiryDays: readExpiryDays(business),
      ipHash: caller,
      userAgent: String(req.headers['user-agent'] || ''),
    });

    // A customer list is the one thing that must not be lost, so this write is pushed to the
    // private snapshot straight away instead of waiting for the fifteen-second tick.
    pushSnapshotNow();

    // One status and one message for every accepted capture. A different answer for a known number,
    // or for one that opted out, would let a stranger probe a business's list by trying numbers.
    res.status(201).json({
      customer: { id: result.customerId },
      // The code the customer shows at the counter. Issued to everyone the same way, so it says
      // nothing about whether this number was already on the list.
      offer: result.offer ?? null,
      message: 'Saved. Your details are with this business.',
    });
  }));

  /**
   * The ticket behind a code.
   *
   * A customer who leaves a number and comes back later has their code on their own device, not in a
   * session, so the page asks for the ticket by code. It answers with the ticket's state and nothing
   * about the person holding it - no name, no number - because a code can be seen by anyone standing
   * near the screen.
   */
  router.get('/ticket', publicWriteRateLimit, asyncHandler((req, res) => {
    const slug = String(req.query.slug || '').trim().slice(0, 80);
    const code = normalizeCode(req.query.code);
    const page = db.get('SELECT business_id FROM landing_pages WHERE slug = ?', [slug]);
    if (!page) throw notFound('That page does not exist.');
    const business = db.get(
      'SELECT id, status, is_demo, name FROM businesses WHERE id = ?',
      [page.business_id],
    );
    if (!business || business.status === 'suspended') throw notFound('That page is not available.');
    if (Number(business.is_demo) === 1) throw notFound('That page is a sample.');
    const found = findTicket(db, code).find((candidate) => candidate.business.id === business.id);
    if (!found) throw notFound('That code was not found on this page.');
    res.json({ ticket: found.ticket, business: { name: business.name } });
  }));

  /**
   * The ticket's own QR. It encodes the screen the shop opens to redeem, so a scan lands on the
   * redemption rather than on a code the shop has to type back in.
   */
  router.get('/ticket/qr', publicWriteRateLimit, asyncHandler(async (req, res) => {
    const slug = String(req.query.slug || '').trim().slice(0, 80);
    const code = normalizeCode(req.query.code);
    const page = db.get('SELECT business_id FROM landing_pages WHERE slug = ?', [slug]);
    if (!page) throw notFound('That page does not exist.');
    const business = db.get('SELECT id, status, is_demo FROM businesses WHERE id = ?', [page.business_id]);
    if (!business || business.status === 'suspended') throw notFound('That page is not available.');
    if (Number(business.is_demo) === 1) throw notFound('That page is a sample.');
    const found = findTicket(db, code).find((candidate) => candidate.business.id === business.id);
    if (!found) throw notFound('That code was not found on this page.');
    // A scannable picture of a dead code is an invitation to try it at the counter, and the ticket
    // page already draws a dead square instead of a QR for a used or expired one.
    if (found.ticket.state !== 'valid') throw badRequest('That code is no longer usable.');
    const url = `${env.appUrl}/app/redeem?c=${found.ticket.code}`;
    res.json({ url, dataUrl: await qrDataUrl(url, 320) });
  }));

  /**
   * A request to stop. Answered the same way whether or not the number is on the list, so the
   * endpoint cannot be used to find out who is. Marketing stops immediately rather than waiting for
   * an admin, because the safe direction for a privacy request is to stop first.
   */
  router.post('/customers/withdrawal', publicWriteRateLimit, asyncHandler((req, res) => {
    const input = z
      .object({ slug: z.string().trim().min(1).max(80), phone: z.string().trim().min(7).max(20) })
      .parse(req.body);

    // The same publication rule as capture: a draft or suspended page collects nothing, including
    // removal requests, so a slug that is not live cannot be used to write rows.
    const page = db.get('SELECT business_id, published FROM landing_pages WHERE slug = ?', [input.slug]);
    if (!page) throw notFound('That page does not exist.');
    const business = db.get('SELECT id, status, is_demo, owner_id, name FROM businesses WHERE id = ?', [page.business_id]);
    if (!business || business.status === 'suspended') throw notFound('That page is not available.');
    if (Number(business.is_demo) === 1) throw notFound('That page is a sample and does not collect customer details.');
    if (Number(page.published) !== 1) throw notFound('That page is not published yet.');

    const caller = visitorHash(req.ip, String(req.headers['user-agent'] || ''));
    if (!allowWithdrawal(business.id as string, input.phone, caller)) {
      throw badRequest('Too many removal requests from this device or for this number. Try again in an hour.');
    }

    const result = withdrawCustomer(db, {
      businessId: business.id as string,
      phone: input.phone,
      source: 'qr_page',
      ipHash: caller,
      userAgent: String(req.headers['user-agent'] || ''),
    });
    pushSnapshotNow();

    // The owner is told every time, so a rise in removals is visible as it happens rather than as a
    // number on a screen a week later. This is the only defence against someone emptying a list.
    if (result.recorded) {
      notify(db, {
        profileId: business.owner_id as string,
        businessId: business.id as string,
        kind: 'customer_withdrawal',
        title: 'A customer asked to stop offers',
        body: `${input.phone.trim()} asked to be removed from ${business.name}. They will not be messaged again unless they ask to be added back. If that was not them, tell us and we can add them back.`,
      });
    }

    res.status(202).json({
      message: 'If that number is on this business\u2019s list, it has been removed and will not be messaged again.',
    });
  }));

  /** A visit to a referral link. Counted once per visitor per day, with no personal data stored. */
  router.post('/referral-visit', publicWriteRateLimit, asyncHandler((req, res) => {
    const { code } = z.object({ code: z.string().trim().min(3).max(16) }).parse(req.body);
    const recorded = recordReferralVisit(db, code, visitorHash(req.ip, String(req.headers['user-agent'] || '')));
    res.status(202).json({ ok: true, recorded });
  }));

  /** Private feedback from a customer. Never published, never linked to the Google review flow. */
  router.post('/feedback', publicWriteRateLimit, asyncHandler((req, res) => {
    const input = z
      .object({
        slug: z.string().trim().min(1).max(80),
        name: z.string().trim().max(80).optional().nullable(),
        phone: z.string().trim().max(20).optional().nullable(),
        rating: z.number().int().min(1).max(5).optional().nullable(),
        message: z.string().trim().min(3).max(2000),
      })
      .parse(req.body);
    const page = db.get('SELECT business_id FROM landing_pages WHERE slug = ?', [input.slug]);
    if (!page) throw notFound('That page does not exist.');
    db.run('INSERT INTO feedback (id, business_id, name, phone, rating, message, status, created_at) VALUES (?,?,?,?,?,?,?,?)', [
      uuid(), page.business_id, input.name ?? null, input.phone ?? null, input.rating ?? null, input.message, 'new', nowIso(),
    ]);
    res.status(201).json({ ok: true, message: 'Thank you. The business sees this privately.' });
  }));

  return router;
}
