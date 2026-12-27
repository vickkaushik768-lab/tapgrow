import type { Db, Row } from '../db';
import { badRequest, conflict } from '../lib/errors';
import { nowIso, uuid } from '../lib/ids';
import type { StoredFile } from './storage';

/**
 * Menu photos for a business's public page.
 *
 * A menu is a photograph of a printed card, so it is stored as an ordered list of images rather
 * than a single link. The files go through the public image storage (the same provider as logos),
 * never the private bucket that holds the database snapshot.
 */

export const MAX_MENU_IMAGES = 12;
/** Base64 adds about a third, and the JSON body limit is 2 MB, so the decoded cap stays under it. */
export const MAX_MENU_BYTES = 1_000_000;

const ALLOWED: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

export interface DecodedImage {
  buffer: Buffer;
  contentType: string;
  ext: string;
}

/** Decodes a data URL and checks the bytes really are the image they claim to be. */
export function decodeImageDataUrl(dataUrl: string): DecodedImage {
  const match = /^data:([a-z/+]+);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!match) throw badRequest('Upload a PNG, JPEG or WebP photo.');
  const mime = match[1];
  if (!ALLOWED[mime]) throw badRequest('Only PNG, JPEG and WebP photos are accepted. SVG is rejected because it can carry script.');
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0) throw badRequest('That file is empty.');
  if (buffer.length > MAX_MENU_BYTES) {
    throw badRequest(`That photo is larger than ${Math.round(MAX_MENU_BYTES / 1000)} KB even after resizing. Try a smaller photo.`);
  }
  const sig = buffer.subarray(0, 12);
  const isPng = sig[0] === 0x89 && sig.toString('ascii', 1, 4) === 'PNG';
  const isJpeg = sig[0] === 0xff && sig[1] === 0xd8;
  const isWebp = sig.toString('ascii', 0, 4) === 'RIFF' && sig.toString('ascii', 8, 12) === 'WEBP';
  if (!(isPng || isJpeg || isWebp)) throw badRequest('That file is not a real image.');
  return { buffer, contentType: mime, ext: ALLOWED[mime] };
}

export interface MenuImage {
  id: string;
  url: string;
  width: number | null;
  height: number | null;
  bytes: number;
  position: number;
  createdAt: string;
}

function mapImage(row: Row): MenuImage {
  return {
    id: row.id,
    url: row.url,
    width: row.width === null || row.width === undefined ? null : Number(row.width),
    height: row.height === null || row.height === undefined ? null : Number(row.height),
    bytes: Number(row.byte_size),
    position: Number(row.position),
    createdAt: row.created_at,
  };
}

export function listMenuImages(db: Db, businessId: string): MenuImage[] {
  const rows = db.all(
    'SELECT * FROM business_menu_images WHERE business_id = ? ORDER BY position, created_at',
    [businessId],
  );
  return rows.map(mapImage);
}

export function addMenuImage(
  db: Db,
  input: {
    businessId: string;
    profileId: string;
    stored: StoredFile;
    width: number | null;
    height: number | null;
    contentType: string;
  },
): MenuImage {
  const count = Number(db.get('SELECT COUNT(*) AS c FROM business_menu_images WHERE business_id = ?', [input.businessId])?.c ?? 0);
  if (count >= MAX_MENU_IMAGES) throw conflict(`A business can have up to ${MAX_MENU_IMAGES} menu photos. Remove one to add another.`);
  const next = Number(
    db.get('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM business_menu_images WHERE business_id = ?', [input.businessId])?.p ?? 0,
  );
  const id = uuid();
  const now = nowIso();
  db.run(
    `INSERT INTO business_menu_images
       (id, business_id, storage_key, url, content_type, byte_size, width, height, position, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id, input.businessId, input.stored.key, input.stored.url, input.contentType, input.stored.bytes,
      input.width, input.height, next, input.profileId, now,
    ],
  );
  return mapImage(db.get('SELECT * FROM business_menu_images WHERE id = ?', [id]) as Row);
}

/** The owner controls the order, so the list they send has to be exactly the set that exists. */
export function reorderMenuImages(db: Db, businessId: string, ids: string[]): MenuImage[] {
  const current = listMenuImages(db, businessId).map((image) => image.id);
  const given = ids.filter((id, index) => ids.indexOf(id) === index);
  const sameSet = given.length === current.length && given.every((id) => current.includes(id));
  if (!sameSet) throw badRequest('That order does not match the photos on this page. Reload and try again.');
  db.transaction(() => {
    given.forEach((id, index) => {
      db.run('UPDATE business_menu_images SET position = ? WHERE id = ? AND business_id = ?', [index, id, businessId]);
    });
  });
  return listMenuImages(db, businessId);
}

export function findMenuImage(db: Db, businessId: string, imageId: string): Row | undefined {
  return db.get('SELECT * FROM business_menu_images WHERE id = ? AND business_id = ?', [imageId, businessId]) as Row | undefined;
}

export function deleteMenuImage(db: Db, businessId: string, imageId: string): Row | undefined {
  const row = findMenuImage(db, businessId, imageId);
  if (!row) return undefined;
  db.transaction(() => {
    db.run('DELETE FROM business_menu_images WHERE id = ? AND business_id = ?', [imageId, businessId]);
    // Close the gap so positions stay 0..n-1 after a removal.
    const rest = db.all('SELECT id FROM business_menu_images WHERE business_id = ? ORDER BY position, created_at', [businessId]);
    rest.forEach((image, index) => {
      db.run('UPDATE business_menu_images SET position = ? WHERE id = ?', [index, image.id]);
    });
  });
  return row;
}
