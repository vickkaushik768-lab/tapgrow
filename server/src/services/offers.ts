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
  return { enabled, percent };
}

/**
 * A short code, derived rather than random so the same customer and business always produce the same
 * one, and hashed with a secret so the code cannot be worked back into a phone number. It is stored
 * anyway: the owner has to look it up, and deriving it on the fly would mean re-deriving for every
 * customer on every search.
 */
export function deriveOfferCode(businessId: string, customerId: string, attempt = 0): string {
  const secret = env.sessionSecret || 'tapgrow-local-offer-salt';
  const digest = createHmac('sha256', secret).update(`${businessId}|${customerId}|${attempt}`).digest();
  let code = '';
  for (let index = 0; index < CODE_LENGTH; index += 1) {
    code += CODE_ALPHABET[digest[index] % CODE_ALPHABET.length];
  }
  return code;
}

/** Gives the customer a code for the live offer, keeping the one they already have. */
export function issueOfferCode(
  db: Db,
  input: { businessId: string; customerId: string; percent: number },
): { code: string; percent: number } {
  // Scoped by business as well as by id: the caller already knows the business, and a lookup that
  // ignores it is one refactor away from reading another business's customer.
  const existing = db.get(
    'SELECT offer_code, offer_percent FROM customers WHERE id = ? AND business_id = ?',
    [input.customerId, input.businessId],
  ) as Row | undefined;
  if (existing?.offer_code) {
    // The percent the code carries, not the one live now: what they were promised stands.
    return {
      code: existing.offer_code as string,
      percent: Number(existing.offer_percent) || input.percent,
    };
  }
  // A collision must never cost a customer their capture, so keep trying far past the point where a
  // six-character code could realistically collide inside one business.
  for (let attempt = 0; attempt < 500; attempt += 1) {
    const code = deriveOfferCode(input.businessId, input.customerId, attempt);
    try {
      db.run(
        'UPDATE customers SET offer_code = ?, offer_percent = ? WHERE id = ? AND business_id = ?',
        [code, input.percent, input.customerId, input.businessId],
      );
      return { code, percent: input.percent };
    } catch (err) {
      if (!/UNIQUE constraint failed|duplicate key value/i.test((err as Error)?.message ?? '')) throw err;
      // Another customer in this business already has that code: derive the next one.
    }
  }
  // Unreachable in practice. Better a capture with no code than a customer turned away.
  return { code: '', percent: input.percent };
}
