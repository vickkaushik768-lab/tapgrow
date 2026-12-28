import { nowIso, qrCodeValue, slugify, uuid } from '../lib/ids';
import { conflict, notFound } from '../lib/errors';
import type { Db } from '../db';

export const DESTINATION_LABELS: Record<string, string> = {
  google_review: 'Leave a Google review',
  instagram: 'Instagram',
  whatsapp: 'WhatsApp',
  website: 'Website',
  facebook: 'Facebook',
  youtube: 'YouTube',
  menu: 'Menu',
  phone: 'Call us',
  directions: 'Directions',
};

const LINK_FIELDS: { field: string; kind: string; transform?: (value: string) => string }[] = [
  { field: 'google_review_url', kind: 'google_review' },
  { field: 'instagram_url', kind: 'instagram' },
  { field: 'whatsapp_number', kind: 'whatsapp', transform: (v) => `https://wa.me/${v.replace(/[^\d]/g, '')}` },
  { field: 'website_url', kind: 'website' },
  { field: 'facebook_url', kind: 'facebook' },
  { field: 'youtube_url', kind: 'youtube' },
  { field: 'menu_url', kind: 'menu' },
  { field: 'phone', kind: 'phone', transform: (v) => `tel:${v.replace(/[^\d+]/g, '')}` },
];

export function uniqueSlug(db: Db, name: string): string {
  const base = slugify(name);
  let candidate = base;
  let n = 2;
  while (db.get('SELECT id FROM landing_pages WHERE slug = ?', [candidate])) {
    candidate = `${base}-${n++}`;
  }
  return candidate;
}

export function uniqueQrCode(db: Db): string {
  for (let attempt = 0; attempt < 12; attempt++) {
    const code = qrCodeValue(9);
    if (!db.get('SELECT id FROM qr_codes WHERE code = ?', [code])) return code;
  }
  throw new Error('Could not allocate a unique QR identifier.');
}

/** Mirrors the business link columns into the destinations the public page renders. */
export function syncDestinations(db: Db, businessId: string) {
  const business = db.get('SELECT * FROM businesses WHERE id = ?', [businessId]);
  if (!business) throw notFound('Business not found.');
  const now = nowIso();
  LINK_FIELDS.forEach(({ field, kind, transform }, index) => {
    const raw = business[field] as string | null;
    const existing = db.get('SELECT * FROM destinations WHERE business_id = ? AND kind = ?', [businessId, kind]);
    if (!raw) {
      if (existing && ['google_review', 'instagram', 'whatsapp', 'website', 'facebook', 'youtube', 'menu', 'phone'].includes(kind)) {
        db.run('DELETE FROM destinations WHERE id = ?', [existing.id]);
      }
      return;
    }
    const url = transform ? transform(raw) : raw;
    if (existing) {
      // The URL follows the field, but the position belongs to the owner: the arrows on My Page
      // are what set the order, and a save on Business Details must not put them back.
      db.run('UPDATE destinations SET url = ?, updated_at = ? WHERE id = ?', [url, now, existing.id]);
    } else {
      db.run(
        `INSERT INTO destinations (id, business_id, kind, label, url, position, enabled, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        [uuid(), businessId, kind, DESTINATION_LABELS[kind] ?? kind, url, index, now, now],
      );
    }
  });
}

/** Google Maps link for an address, when the owner has not supplied one. */
export function mapsLink(address: string | null | undefined, mapsUrl?: string | null): string | null {
  if (mapsUrl) return mapsUrl;
  if (!address) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}

export function createBusiness(
  db: Db,
  input: { ownerId: string; name: string; category: string } & Record<string, unknown>,
) {
  const now = nowIso();
  const id = uuid();
  const slug = uniqueSlug(db, input.name);
  const code = uniqueQrCode(db);
  const plan = db.get("SELECT id FROM plans WHERE code = 'tapgrow_standard'");
  if (!plan) throw notFound('The TapGrow plan is not configured.');

  db.run(
    `INSERT INTO businesses (id, owner_id, name, slug, category, description, logo_url, address, phone,
        website_url, instagram_url, facebook_url, youtube_url, whatsapp_number, google_review_url, menu_url,
        status, published, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 0, ?, ?)`,
    [
      id, input.ownerId, input.name, slug, input.category,
      (input.description as string) ?? '', (input.logoUrl as string) ?? null, (input.address as string) ?? null,
      (input.phone as string) ?? null, (input.websiteUrl as string) ?? null, (input.instagramUrl as string) ?? null,
      (input.facebookUrl as string) ?? null, (input.youtubeUrl as string) ?? null, (input.whatsappNumber as string) ?? null,
      (input.googleReviewUrl as string) ?? null, (input.menuUrl as string) ?? null, now, now,
    ],
  );
  db.run(
    `INSERT INTO memberships (id, business_id, profile_id, role, created_at) VALUES (?, ?, ?, 'owner', ?)`,
    [uuid(), id, input.ownerId, now],
  );
  db.run(
    `INSERT INTO qr_codes (id, business_id, code, status, created_at) VALUES (?, ?, ?, 'active', ?)`,
    [uuid(), id, code, now],
  );
  db.run(
    `INSERT INTO landing_pages (id, business_id, slug, headline, subheadline, theme, published, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'champagne', 0, ?, ?)`,
    [uuid(), id, slug, input.name, (input.description as string)?.slice(0, 140) ?? '', now, now],
  );
  db.run(
    `INSERT INTO subscriptions (id, business_id, plan_id, status, created_at, updated_at)
     VALUES (?, ?, ?, 'none', ?, ?)`,
    [uuid(), id, plan.id as string, now, now],
  );
  syncDestinations(db, id);
  return db.get('SELECT * FROM businesses WHERE id = ?', [id])!;
}

export function updateBusiness(db: Db, businessId: string, patch: Record<string, unknown>) {
  const allowed = [
    'name', 'category', 'description', 'logo_url', 'address', 'phone', 'website_url', 'instagram_url',
    'facebook_url', 'youtube_url', 'whatsapp_number', 'google_review_url', 'menu_url',
    'cover_image_url', 'opening_hours', 'maps_url',
    // Set from its own endpoint, but still through this function so updated_at moves with it.
    'capture_offer_enabled', 'capture_offer_percent', 'capture_offer_expiry_days',
    'theme_accent', 'theme_world', 'dish_count', 'founded_year',
  ];
  const sets: string[] = [];
  const params: unknown[] = [];
  for (const [key, value] of Object.entries(patch)) {
    if (!allowed.includes(key)) continue;
    sets.push(`${key} = ?`);
    params.push(value ?? null);
  }
  if (!sets.length) return db.get('SELECT * FROM businesses WHERE id = ?', [businessId])!;
  sets.push('updated_at = ?');
  params.push(nowIso(), businessId);
  db.run(`UPDATE businesses SET ${sets.join(', ')} WHERE id = ?`, params as any[]);
  if (patch.name) {
    db.run('UPDATE landing_pages SET headline = ?, updated_at = ? WHERE business_id = ? AND (headline IS NULL OR headline = ?)', [
      patch.name, nowIso(), businessId, db.get('SELECT name FROM businesses WHERE id = ?', [businessId])?.name ?? '',
    ]);
  }
  syncDestinations(db, businessId);
  return db.get('SELECT * FROM businesses WHERE id = ?', [businessId])!;
}

export function businessSummary(db: Db, business: Record<string, any>) {
  const qr = db.get('SELECT code, status FROM qr_codes WHERE business_id = ?', [business.id]);
  const page = db.get('SELECT slug, published FROM landing_pages WHERE business_id = ?', [business.id]);
  return {
    id: business.id,
    name: business.name,
    slug: business.slug,
    category: business.category,
    status: business.status,
    published: Number(business.published) === 1,
    isDemo: Number(business.is_demo) === 1,
    logoUrl: business.logo_url,
    qrCode: qr?.code ?? null,
    publicPath: page ? `/b/${page.slug}` : null,
    createdAt: business.created_at,
  };
}

export function ensureSlugAvailable(db: Db, slug: string, businessId: string): boolean {
  const row = db.get('SELECT business_id FROM landing_pages WHERE slug = ?', [slug]);
  return !row || row.business_id === businessId;
}

export function setPublished(db: Db, businessId: string, published: boolean) {
  const now = nowIso();
  const page = db.get('SELECT id FROM landing_pages WHERE business_id = ?', [businessId]);
  if (!page) throw notFound('Landing page not found.');
  db.run('UPDATE landing_pages SET published = ?, published_at = ?, updated_at = ? WHERE business_id = ?', [
    published ? 1 : 0, published ? now : null, now, businessId,
  ]);
  db.run('UPDATE businesses SET published = ?, updated_at = ? WHERE id = ?', [published ? 1 : 0, now, businessId]);
  return db.get('SELECT * FROM landing_pages WHERE business_id = ?', [businessId])!;
}

export function assertUniqueName(db: Db, ownerId: string, name: string, excludeId?: string) {
  const row = db.get(
    'SELECT id FROM businesses WHERE owner_id = ? AND lower(name) = lower(?) AND id != ?',
    [ownerId, name, excludeId ?? ''],
  );
  if (row) throw conflict('You already have a business with that name.');
}
