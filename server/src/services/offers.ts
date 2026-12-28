import { createHmac } from 'node:crypto';
import type { Db, Row } from '../db';
import { badRequest } from '../lib/errors';
import { env } from '../env';
import { wordsFor, worldForRow } from '../../../shared/worlds';

/**
 * A capture offer: the reason someone leaves a number and a birthday.
 *
 * Two things this file is careful about.
 *   1. The discount is not a condition of the marketing tick. The offer is for leaving the number;
 *      the tick is separate and optional, and the wording says both plainly.
 *   2. The offer that was live when someone signed up is copied onto their record and onto the
 *      consent evidence. Raising or dropping the percent later must never rewrite what an earlier
 *      customer was promised.
 */

export const DEFAULT_EXPIRY_DAYS = 7;
export const MIN_EXPIRY_DAYS = 1;
export const MAX_EXPIRY_DAYS = 90;

export const DEFAULT_OFFER_PERCENT = 20;
export const MIN_OFFER_PERCENT = 5;
export const MAX_OFFER_PERCENT = 90;

/** No O/0, I/1, S/5, B/8, Z/2: a code has to survive being read out loud at a counter. */
const CODE_ALPHABET = 'ACDEFGHJKLMNPQRTUVWXY34679';
const CODE_LENGTH = 6;

export interface CaptureOffer {
  percent: number;
  headline: string;
  text: string;
}

export interface OfferSettings {
  enabled: boolean;
  percent: number;
  /** How many days a ticket lasts. */
  expiryDays: number;
}

export function parsePercent(value: unknown): number {
  const percent = Number(value);
  if (!Number.isInteger(percent) || percent < MIN_OFFER_PERCENT || percent > MAX_OFFER_PERCENT) {
    throw badRequest(`Choose a discount between ${MIN_OFFER_PERCENT} and ${MAX_OFFER_PERCENT} percent.`);
  }
  return percent;
}

/**
 * What the customer reads, built from the percent so the two can never disagree.
 *
 * The tail comes from the business's world - an order for a cafe, a visit for a salon, a membership
 * for a gym - because the same sentence is previewed to the owner, rendered on the page and stored
 * against the customer's consent. If those three ever differ, the consent record is a lie.
 */
export function offerWording(businessName: string, percent: number, tail: string): CaptureOffer {
  return {
    percent,
    headline: `${percent}% ${tail}`,
    text:
      `${businessName} gives you ${percent}% ${tail} when you leave your number on this page. ` +
      'The two message boxes are optional and the discount does not depend on them.',
  };
}

/** The public card's version: the headline plus one line that keeps the tick separate from the discount. */
export function offerCard(offer: CaptureOffer): { percent: number; headline: string; note: string } {
  return {
    percent: offer.percent,
    headline: offer.headline,
    note: 'Leaving your number gets you the discount. Ticking a message box is optional and does not change it.',
  };
}

/** Reads the offer off a business row. Returns null when it is switched off, which is the default. */
export function readOffer(business: Row | undefined | null): CaptureOffer | null {
  if (!business) return null;
  if (Number(business.capture_offer_enabled) !== 1) return null;
  const percent = Number(business.capture_offer_percent);
  if (!Number.isInteger(percent) || percent < MIN_OFFER_PERCENT || percent > MAX_OFFER_PERCENT) return null;
  const tail = wordsFor(worldForRow(business)).offer;
  return offerWording((business.name as string) || 'This business', percent, tail);
}

export function readSettings(business: Row | undefined | null): OfferSettings {
  const enabled = Boolean(business && Number(business.capture_offer_enabled) === 1);
  const stored = Number(business?.capture_offer_percent);
  const percent = Number.isInteger(stored) && stored >= MIN_OFFER_PERCENT && stored <= MAX_OFFER_PERCENT
    ? stored
    : DEFAULT_OFFER_PERCENT;
  return { enabled, percent, expiryDays: readExpiryDays(business) };
}

/**
 * A short code, derived rather than random so the same customer and business always produce the same
 * one, and hashed with a secret so the code cannot be worked back into a phone number. It is stored
 * anyway: the owner has to look it up, and deriving it on the fly would mean re-deriving for every
 * customer on every search.
 */
export function deriveOfferCode(businessId: string, customerId: string, attempt = 0, nonce = ''): string {
  const secret = env.sessionSecret || 'tapgrow-local-offer-salt';
  const digest = createHmac('sha256', secret).update(`${businessId}|${customerId}|${attempt}|${nonce}`).digest();
  let code = '';
  for (let index = 0; index < CODE_LENGTH; index += 1) {
    code += CODE_ALPHABET[digest[index] % CODE_ALPHABET.length];
  }
  return code;
}

/** How long a ticket lives. The owner sets it per business; seven days is the default. */
export function readExpiryDays(business: Row | undefined | null): number {
  const stored = Number(business?.capture_offer_expiry_days);
  if (!Number.isInteger(stored) || stored < MIN_EXPIRY_DAYS || stored > MAX_EXPIRY_DAYS) return DEFAULT_EXPIRY_DAYS;
  return stored;
}

export function parseExpiryDays(value: unknown): number {
  const days = Number(value);
  if (!Number.isInteger(days) || days < MIN_EXPIRY_DAYS || days > MAX_EXPIRY_DAYS) {
    throw badRequest(`Choose how long a code lasts, from ${MIN_EXPIRY_DAYS} to ${MAX_EXPIRY_DAYS} days.`);
  }
  return days;
}

export type TicketState = 'valid' | 'used' | 'expired';

export interface OfferTicket {
  code: string;
  percent: number;
  issuedAt: string | null;
  expiresAt: string | null;
  redeemedAt: string | null;
  state: TicketState;
}

/**
 * What a ticket is doing right now.
 *
 * Used beats expired: a code that was redeemed before its window closed reads as used, which is what
 * the shop needs to see, and only a code that ran out unused reads as expired.
 */
export function ticketState(row: Row, now: number = Date.now()): TicketState {
  if (row.offer_redeemed_at) return 'used';
  const expires = row.offer_expires_at ? Date.parse(String(row.offer_expires_at)) : NaN;
  if (Number.isFinite(expires) && expires <= now) return 'expired';
  return 'valid';
}

export function ticketFromRow(row: Row | undefined | null): OfferTicket | null {
  if (!row || !row.offer_code) return null;
  return {
    code: String(row.offer_code),
    percent: Number(row.offer_percent) || 0,
    issuedAt: (row.offer_issued_at as string) ?? null,
    expiresAt: (row.offer_expires_at as string) ?? null,
    redeemedAt: (row.offer_redeemed_at as string) ?? null,
    state: ticketState(row),
  };
}

/**
 * Gives the customer the ticket for the live offer, or hands back the one they already hold.
 *
 * One number, one ticket, one business. A ticket that has been used or has run out is *not* replaced
 * here: that is the whole point of the change, because a code that quietly reappears on every visit
 * is an offer that never ends. Only the owner's reset clears the row, and only then is a new code
 * minted - with the reset time mixed into the derivation, so the new code is a different one.
 */
export function issueTicket(
  db: Db,
  input: { businessId: string; customerId: string; percent: number; expiryDays: number; now: string },
): OfferTicket | null {
  const row = db.get('SELECT * FROM customers WHERE id = ? AND business_id = ?', [
    input.customerId, input.businessId,
  ]) as Row | undefined;
  if (!row) return null;
  const held = ticketFromRow(row);
  if (held) return held;

  const expiresAt = new Date(Date.parse(input.now) + input.expiryDays * 24 * 60 * 60 * 1000).toISOString();
  const nonce = (row.offer_reset_at as string) || '';
  for (let attempt = 0; attempt < 500; attempt += 1) {
    const code = deriveOfferCode(input.businessId, input.customerId, attempt, nonce);
    try {
      db.run(
        `UPDATE customers
            SET offer_code = ?, offer_percent = ?, offer_issued_at = ?, offer_expires_at = ?, offer_redeemed_at = NULL
          WHERE id = ? AND business_id = ?`,
        [code, input.percent, input.now, expiresAt, input.customerId, input.businessId],
      );
      return {
        code, percent: input.percent, issuedAt: input.now, expiresAt, redeemedAt: null, state: 'valid',
      };
    } catch (err) {
      if (!/UNIQUE constraint failed|duplicate key value/i.test((err as Error)?.message ?? '')) throw err;
      // Another customer in this business already holds that code: derive the next one.
    }
  }
  return null;
}

/** A code as it was typed or scanned: upper case, and only the characters the alphabet uses. */
export function normalizeCode(input: unknown): string {
  return String(input ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);
}

export interface TicketLookup {
  customer: Row;
  business: Row;
  ticket: OfferTicket;
}

/**
 * Finds the ticket behind a code. Codes are unique inside a business, not across the platform, so
 * this returns every business holding that code and the caller decides which ones it may see.
 */
export function findTicket(db: Db, code: string): TicketLookup[] {
  const normalized = normalizeCode(code);
  if (normalized.length !== CODE_LENGTH) return [];
  const rows = db.all(
    `SELECT c.*, b.id AS b_id, b.name AS b_name
       FROM customers c JOIN businesses b ON b.id = c.business_id
      WHERE c.offer_code = ?
      LIMIT 5`,
    [normalized],
  ) as Row[];
  return rows.map((row) => ({
    customer: row,
    business: { id: row.b_id, name: row.b_name } as Row,
    ticket: ticketFromRow(row)!,
  }));
}

/**
 * Marks a ticket used, once. A second attempt changes nothing and says so rather than failing: the
 * shop tapping twice must not look like an error, and the first redemption time is the true one.
 */
export function redeemTicket(
  db: Db,
  input: { businessId: string; customerId: string; now: string },
): OfferTicket | null {
  const row = db.get('SELECT * FROM customers WHERE id = ? AND business_id = ?', [
    input.customerId, input.businessId,
  ]) as Row | undefined;
  if (!row) return null;
  const state = ticketState(row, Date.parse(input.now));
  if (state === 'expired') throw badRequest('That code has expired and cannot be used.');
  if (state === 'used') return ticketFromRow(row);
  db.run(
    'UPDATE customers SET offer_redeemed_at = ? WHERE id = ? AND business_id = ? AND offer_redeemed_at IS NULL',
    [input.now, input.customerId, input.businessId],
  );
  const updated = db.get('SELECT * FROM customers WHERE id = ? AND business_id = ?', [
    input.customerId, input.businessId,
  ]) as Row;
  return ticketFromRow(updated);
}

/**
 * The owner's reset. It clears the ticket rather than editing it, so the next capture mints a fresh
 * code - and because the reset time is the derivation nonce, the fresh code is not the old one.
 */
export function resetTicket(db: Db, input: { businessId: string; customerId: string; now: string }): boolean {
  const row = db.get('SELECT id FROM customers WHERE id = ? AND business_id = ?', [
    input.customerId, input.businessId,
  ]) as Row | undefined;
  if (!row) return false;
  db.run(
    `UPDATE customers
        SET offer_code = NULL, offer_percent = NULL, offer_issued_at = NULL, offer_expires_at = NULL,
            offer_redeemed_at = NULL, offer_reset_at = ?
      WHERE id = ? AND business_id = ?`,
    [input.now, input.customerId, input.businessId],
  );
  return true;
}
