import { randomBytes, randomUUID, createHash } from 'node:crypto';

export const uuid = (): string => randomUUID();

/** A generated password for a freshly seeded admin when the operator has not supplied one. */
export function randomPassword(length = 20): string {
  const alphabet = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) out += alphabet[bytes[i] % alphabet.length];
  return `${out}9!Aa`;
}

/** QR public identifier: unguessable, URL-safe, unambiguous alphabet (no 0/O/1/I). */
const QR_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function qrCodeValue(length = 9): string {
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) out += QR_ALPHABET[bytes[i] % QR_ALPHABET.length];
  return `TG${out}`;
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function slugify(input: string, fallback = 'business'): string {
  const base = input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 48);
  return base || fallback;
}

export const nowIso = (): string => new Date().toISOString();
export const addDays = (iso: string, days: number): string =>
  new Date(new Date(iso).getTime() + days * 86_400_000).toISOString();
export const addMonths = (iso: string, months: number): string => {
  const d = new Date(iso);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const daysInMonth = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, daysInMonth));
  return d.toISOString();
};
