import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import type { Db } from '../db';
import { asyncHandler } from '../lib/http';
import { notFound } from '../lib/errors';
import { nowIso, uuid } from '../lib/ids';
import { deviceCategory, osFamily } from '../services/analytics';
import { getPlan } from '../services/subscription';
import { publicWriteRateLimit } from '../lib/ratelimit';
import { CATEGORY_LABELS, type Category } from '../lib/validate';
import { mapsLink } from '../services/business';
import { env } from '../env';
import { qrPng, qrUrl } from '../services/qr';
import { storageStatus } from '../services/storage';
import { visitorHash } from '../lib/privacy';
import { recordReferralVisit } from '../services/referral';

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
    },
    page: page ? { headline: page.headline, subheadline: page.subheadline, theme: page.theme } : null,
    destinations: destinations.map((d) => ({ id: d.id, kind: d.kind, label: d.label, url: d.url })),
    coverImageUrl: business.cover_image_url ?? null,
    mapsUrl: mapsLink(business.address as string, business.maps_url as string),
    openingHours: business.opening_hours ? JSON.parse(business.opening_hours as string) : null,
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
        scanId: z.string().uuid().optional().nullable(),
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
    db.run(
      `INSERT INTO click_events (id, business_id, destination_id, kind, occurred_at, device_category, scan_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        uuid(), page.business_id, destination?.id ?? null, destination?.kind ?? input.kind, nowIso(),
        deviceCategory(String(req.headers['user-agent'] || '')), input.scanId ?? null,
      ],
    );
    res.status(202).json({ ok: true, recorded: true });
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
