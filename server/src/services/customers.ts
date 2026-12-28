import type { Db, Row } from '../db';
import { badRequest } from '../lib/errors';
import { nowIso, uuid } from '../lib/ids';
import {
  CONSENT_CHANNELS, CONSENT_NOTICE, CONSENT_POLICY_VERSION, WITHDRAWAL_NOTICE, WITHDRAWAL_POLICY_VERSION,
  consentCopy, consentHash, withdrawalHash, type ConsentChannel,
} from './consent';
import { issueTicket, ticketFromRow, type CaptureOffer, type OfferTicket } from './offers';
import { normalizeIndianMobile } from '../../../shared/phone';
import { audit } from '../lib/audit';

export { normalizeIndianMobile };

/**
 * Customer capture for the public QR page.
 *
 * Everything that decides whether a customer may be messaged lives here, in one place, so there is
 * a single answer to "is this person marketing-eligible" for the campaigns that come later.
 * The rule: a captured number is not eligible. Only a ticked box makes it eligible, and only for
 * that channel.
 *
 * The capture is unauthenticated, so it may only ever ADD consent. It cannot rename an existing
 * customer, cannot add a birthday to one, and cannot re-subscribe anyone who asked to be removed.
 */

/** A 10-digit Indian mobile number, in any of the shapes people type, becomes +91XXXXXXXXXX. */

const DAYS_IN_MONTH: Record<number, number> = {
  1: 31, 2: 29, 3: 31, 4: 30, 5: 31, 6: 30, 7: 31, 8: 31, 9: 30, 10: 31, 11: 30, 12: 31,
};

/** Birthday is day and month only: no year, so no age is collected and no fake year is stored. */
export function parseBirthday(month: unknown, day: unknown): { month: number; day: number } | null {
  if (month === null || month === undefined || month === '' || day === null || day === undefined || day === '') return null;
  const m = Number(month);
  const d = Number(day);
  if (!Number.isInteger(m) || !Number.isInteger(d) || !DAYS_IN_MONTH[m] || d < 1 || d > DAYS_IN_MONTH[m]) {
    throw badRequest('That birthday is not a real date.');
  }
  return { month: m, day: d };
}

export interface CaptureInput {
  businessId: string;
  landingSlug: string | null;
  scanId: string | null;
  fullName: string;
  phone: string;
  birthMonth: unknown;
  birthDay: unknown;
  consent: Partial<Record<ConsentChannel, boolean>>;
  /** The offer live at this moment, copied onto the evidence so a later change cannot rewrite it. */
  offer?: CaptureOffer | null;
  /** How long a ticket lasts at this business. */
  expiryDays?: number;
  ipHash: string | null;
  userAgent: string | null;
}

export interface CaptureResult {
  customerId: string;
  created: boolean;
  marketingEligible: boolean;
  channels: ConsentChannel[];
  /**
   * Present when a capture offer was live: the code and the percent it carries. Nothing here says
   * whether this number was seen before - the percent is simply the one their code holds.
   */
  offer?: { code: string; percent: number } | null;
  /** Internal only. Never returned to the caller: it would tell a stranger who opted out. */
  blocked: boolean;
}

function isUniqueViolation(err: unknown): boolean {
  const message = (err as Error)?.message ?? '';
  return /UNIQUE constraint failed|duplicate key value/i.test(message);
}

function recordConsent(
  db: Db,
  input: {
    customerId: string;
    businessId: string;
    channel: ConsentChannel;
    granted: boolean;
    source: string;
    offer?: CaptureOffer | null;
    ipHash: string | null;
    userAgent: string | null;
  },
): void {
  const copy = consentCopy(input.channel);
  const offerText = input.offer?.text ?? '';
  db.run(
    `INSERT INTO customer_consents
       (id, customer_id, business_id, channel, granted, policy_version, policy_text, notice_text, policy_hash,
        offer_text, offer_percent, source, ip_hash, user_agent, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      uuid(), input.customerId, input.businessId, input.channel, input.granted ? 1 : 0,
      CONSENT_POLICY_VERSION, copy.text, CONSENT_NOTICE, consentHash(copy.text, CONSENT_NOTICE, offerText),
      offerText, input.offer?.percent ?? null,
      input.source, input.ipHash, (input.userAgent || '').slice(0, 300), nowIso(),
    ],
  );
}

function eligibleFrom(whatsapp: number, sms: number, unsubscribedAt: unknown): boolean {
  if (unsubscribedAt) return false;
  return whatsapp === 1 || sms === 1;
}

export function captureCustomer(db: Db, input: CaptureInput): CaptureResult {
  const e164 = normalizeIndianMobile(input.phone);
  if (!e164) throw badRequest('Enter a 10-digit Indian mobile number.');
  const birthday = parseBirthday(input.birthMonth, input.birthDay);
  const fullName = input.fullName.trim().replace(/\s+/g, ' ');
  if (fullName.length < 2) throw badRequest('Enter a name of at least 2 characters.');
  const wanted = CONSENT_CHANNELS.filter((c) => input.consent[c] === true);
  const now = nowIso();

  // One transaction: the customer row and its evidence rows are written together or not at all.
  return db.transaction(() => {
    let existing = db.get('SELECT * FROM customers WHERE business_id = ? AND phone_e164 = ?', [input.businessId, e164]) as Row | undefined;
    let created = false;

    if (!existing) {
      try {
        const id = uuid();
        db.run(
          `INSERT INTO customers
             (id, business_id, full_name, phone_e164, phone_raw, birth_month, birth_day, source, landing_slug, scan_id,
              whatsapp_marketing_consent, sms_marketing_consent, marketing_eligible, capture_count, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'qr_page', ?, ?, 0, 0, 0, 0, ?, ?)`,
          [
            id, input.businessId, fullName, e164, String(input.phone ?? '').slice(0, 32),
            birthday?.month ?? null, birthday?.day ?? null, input.landingSlug, input.scanId, now, now,
          ],
        );
        created = true;
        existing = db.get('SELECT * FROM customers WHERE id = ?', [id]) as Row;
      } catch (err) {
        // Two simultaneous captures of one number: the loser of the race re-reads the winner's row
        // and continues as a repeat visit, instead of failing the customer with a 500.
        if (!isUniqueViolation(err)) throw err;
        existing = db.get('SELECT * FROM customers WHERE business_id = ? AND phone_e164 = ?', [input.businessId, e164]) as Row | undefined;
        if (!existing) throw err;
      }
    }

    const blocked = Boolean(existing.unsubscribed_at);

    // Evidence is written when it says something new. A customer who submits the same number again
    // with the same boxes has already told us this, and a second identical row would turn a repeat
    // visit into a stack of copies that says the person agreed twice. A changed tick, a first
    // capture, or a different offer wording still gets its own row.
    const previous = db.all(
      `SELECT channel, granted, offer_text, offer_percent FROM customer_consents
        WHERE customer_id = ? ORDER BY created_at DESC LIMIT 8`,
      [existing.id],
    ) as Row[];
    const latest = new Map<string, Row>();
    for (const row of previous) {
      if (!latest.has(String(row.channel))) latest.set(String(row.channel), row);
    }
    for (const channel of CONSENT_CHANNELS) {
      const granted = !blocked && wanted.includes(channel);
      const last = latest.get(channel);
      const same = Boolean(
        last
        && Number(last.granted) === (granted ? 1 : 0)
        && String(last.offer_text ?? '') === (input.offer?.text ?? '')
        && Number(last.offer_percent ?? 0) === Number(input.offer?.percent ?? 0),
      );
      if (same) continue;
      recordConsent(db, {
        customerId: existing.id as string,
        businessId: input.businessId,
        channel,
        // A removed customer who ticks a box is refused, and the evidence must say refused. The
        // flags already hold at zero; this keeps the evidence from claiming the opposite.
        granted,
        source: 'qr_page',
        offer: input.offer ?? null,
        ipHash: input.ipHash,
        userAgent: input.userAgent,
      });
    }

    // Consent flags only ever go up, and never for someone who asked to be removed.
    const whatsapp = blocked
      ? Number(existing.whatsapp_marketing_consent)
      : Math.max(Number(existing.whatsapp_marketing_consent), wanted.includes('whatsapp') ? 1 : 0);
    const sms = blocked
      ? Number(existing.sms_marketing_consent)
      : Math.max(Number(existing.sms_marketing_consent), wanted.includes('sms') ? 1 : 0);

    db.run(
      `UPDATE customers
          SET full_name = ?, whatsapp_marketing_consent = ?, sms_marketing_consent = ?, marketing_eligible = ?,
              capture_count = capture_count + 1, last_capture_at = ?, updated_at = ?
        WHERE id = ?`,
      [
        // A name that is already set stays. Only an empty one is filled in.
        (existing.full_name as string) || fullName,
        whatsapp, sms, eligibleFrom(whatsapp, sms, existing.unsubscribed_at) ? 1 : 0,
        now, now, existing.id,
      ],
    );

    // An offer code is issued whether the customer is new, returning or removed, so the answer
    // cannot be used to tell those apart. A removed customer keeps the code they already had, and
    // the response says nothing about which of those this was.
    const offer = input.offer
      ? issueTicket(db, {
          businessId: input.businessId,
          customerId: existing.id as string,
          percent: input.offer.percent,
          expiryDays: input.expiryDays ?? 7,
          now,
        })
      : null;

    return {
      customerId: existing.id as string,
      created,
      marketingEligible: eligibleFrom(whatsapp, sms, existing.unsubscribed_at),
      channels: wanted,
      offer,
      blocked,
    };
  });
}

export interface WithdrawalInput {
  businessId: string;
  phone: string;
  source: string;
  ipHash: string | null;
  userAgent: string | null;
}

/**
 * A request to stop. Recorded whether or not the number is on the list, so the request is evidence
 * either way. Marketing stops immediately rather than waiting for an admin: the safe direction for
 * a privacy request is to stop first and ask afterwards.
 */
export function withdrawCustomer(db: Db, input: WithdrawalInput): { recorded: boolean } {
  const e164 = normalizeIndianMobile(input.phone);
  if (!e164) return { recorded: false };
  const now = nowIso();
  return db.transaction(() => {
    const customer = db.get('SELECT * FROM customers WHERE business_id = ? AND phone_e164 = ?', [input.businessId, e164]) as Row | undefined;
    db.run(
      `INSERT INTO customer_withdrawals
         (id, business_id, customer_id, phone_e164, notice_version, notice_text, notice_hash, source, ip_hash, user_agent, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        uuid(), input.businessId, customer?.id ?? null, e164, WITHDRAWAL_POLICY_VERSION, WITHDRAWAL_NOTICE,
        withdrawalHash(WITHDRAWAL_NOTICE), input.source, input.ipHash, (input.userAgent || '').slice(0, 300), now,
      ],
    );
    if (!customer) return { recorded: false };
    db.run(
      `UPDATE customers
          SET unsubscribed_at = COALESCE(unsubscribed_at, ?), whatsapp_marketing_consent = 0, sms_marketing_consent = 0,
              marketing_eligible = 0, updated_at = ?
        WHERE id = ?`,
      [now, now, customer.id],
    );
    return { recorded: true };
  });
}

/**
 * An admin putting a number back on the list after the customer asks to be added again. It clears
 * the block and nothing else: consent stays at zero, so the customer has to tick a box themselves.
 */
export function restoreCustomer(db: Db, customerId: string, actor: { id: string; email: string }, note: string): Row | null {
  const customer = db.get('SELECT * FROM customers WHERE id = ?', [customerId]) as Row | undefined;
  if (!customer) return null;
  const now = nowIso();
  db.transaction(() => {
    db.run(
      'UPDATE customers SET unsubscribed_at = NULL, marketing_eligible = 0, updated_at = ? WHERE id = ?',
      [now, customerId],
    );
    db.run(
      `UPDATE customer_withdrawals SET honoured_at = ?, honoured_by = ?, honoured_note = ?
        WHERE customer_id = ? AND honoured_at IS NULL`,
      [now, actor.email, note.slice(0, 300), customerId],
    );
  });
  return db.get('SELECT * FROM customers WHERE id = ?', [customerId]) as Row;
}

/**
 * An operator recording that a customer asked to stop, after reading the reply on their phone.
 *
 * TapGrow has no WhatsApp connection, so the reply never reaches the app; this is how the person who
 * read it writes it down. It sets the same flag the counts read (unsubscribed_at, consent cleared),
 * so the campaign screen cannot keep counting someone as messageable after this. It deliberately
 * does not write a customer_withdrawals row: that table is the customer's own signed notice, and an
 * operator typing on their behalf is not that. The audit log carries who did it and the note.
 */
export function stopCustomer(db: Db, customerId: string, actor: { id: string; email: string }, note: string): Row | null {
  const customer = db.get('SELECT * FROM customers WHERE id = ?', [customerId]) as Row | undefined;
  if (!customer) return null;
  const now = nowIso();
  db.run(
    `UPDATE customers
        SET unsubscribed_at = COALESCE(unsubscribed_at, ?), whatsapp_marketing_consent = 0, sms_marketing_consent = 0,
            marketing_eligible = 0, updated_at = ?
      WHERE id = ?`,
    [now, now, customerId],
  );
  audit(db, {
    actorId: actor.id,
    actorEmail: actor.email,
    action: 'customer.stopped_by_operator',
    entityType: 'customer',
    entityId: customerId,
    businessId: customer.business_id as string,
    metadata: { note: note.slice(0, 300), source: 'operator read a reply' },
  });
  return db.get('SELECT * FROM customers WHERE id = ?', [customerId]) as Row;
}

export interface CustomerListFilter {
  businessId?: string;
  q?: string;
  consent?: 'all' | 'whatsapp' | 'sms' | 'none' | 'removed';
  birthdayMonth?: number | null;
  limit?: number;
  offset?: number;
}

const CONSENT_VERSION_SQL = `(SELECT cc.policy_version FROM customer_consents cc WHERE cc.customer_id = c.id ORDER BY cc.created_at DESC LIMIT 1)`;
const CONSENT_AT_SQL = `(SELECT cc.created_at FROM customer_consents cc WHERE cc.customer_id = c.id ORDER BY cc.created_at DESC LIMIT 1)`;

function whereClause(filter: CustomerListFilter): { sql: string; params: unknown[] } {
  const where: string[] = [];
  const params: unknown[] = [];
  if (filter.businessId) {
    where.push('c.business_id = ?');
    params.push(filter.businessId);
  }
  if (filter.q) {
    where.push('(c.full_name LIKE ? OR c.phone_e164 LIKE ? OR c.offer_code LIKE ?)');
    params.push(`%${filter.q}%`, `%${filter.q}%`, `%${String(filter.q).toUpperCase()}%`);
  }
  if (filter.consent === 'whatsapp') where.push('c.whatsapp_marketing_consent = 1 AND c.unsubscribed_at IS NULL');
  if (filter.consent === 'sms') where.push('c.sms_marketing_consent = 1 AND c.unsubscribed_at IS NULL');
  if (filter.consent === 'none') where.push('c.marketing_eligible = 0 AND c.unsubscribed_at IS NULL');
  if (filter.consent === 'removed') where.push('c.unsubscribed_at IS NOT NULL');
  if (filter.birthdayMonth) {
    where.push('c.birth_month = ?');
    params.push(filter.birthdayMonth);
  }
  return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

export function listCustomers(db: Db, filter: CustomerListFilter = {}) {
  const { sql, params } = whereClause(filter);
  const limit = Math.min(Math.max(Number(filter.limit) || 50, 1), 500);
  const offset = Math.max(Number(filter.offset) || 0, 0);
  const total = Number(db.get(`SELECT COUNT(*) AS c FROM customers c ${sql}`, params as never)?.c ?? 0);
  const rows = db.all(
    `SELECT c.*, b.name AS business_name, ${CONSENT_VERSION_SQL} AS consent_version, ${CONSENT_AT_SQL} AS consent_at
       FROM customers c JOIN businesses b ON b.id = c.business_id
      ${sql}
      ORDER BY c.created_at DESC, c.id
      LIMIT ${limit} OFFSET ${offset}`,
    params as never,
  );
  return { customers: rows.map(mapCustomer), total, limit, offset, hasMore: offset + rows.length < total };
}

export function mapCustomer(row: Row) {
  return {
    id: row.id,
    businessId: row.business_id,
    businessName: row.business_name ?? null,
    fullName: row.full_name,
    phone: row.phone_e164,
    birthDay: row.birth_day === null || row.birth_day === undefined ? null : Number(row.birth_day),
    birthMonth: row.birth_month === null || row.birth_month === undefined ? null : Number(row.birth_month),
    whatsappConsent: Number(row.whatsapp_marketing_consent) === 1,
    smsConsent: Number(row.sms_marketing_consent) === 1,
    marketingEligible: Number(row.marketing_eligible) === 1,
    unsubscribed: Boolean(row.unsubscribed_at),
    unsubscribedAt: row.unsubscribed_at ?? null,
    offerCode: row.offer_code ?? null,
    offerPercent: row.offer_percent === null || row.offer_percent === undefined ? null : Number(row.offer_percent),
    consentVersion: row.consent_version ?? null,
    consentAt: row.consent_at ?? null,
    source: row.source,
    captures: Number(row.capture_count ?? 1),
    createdAt: row.created_at,
    lastCaptureAt: row.last_capture_at,
  };
}

/**
 * Totals for the whole platform, or for one business when a businessId is given. A filtered list
 * must never sit under platform-wide totals: an owner looking at their own rows would otherwise be
 * told there are hundreds of customers when they have twelve.
 */
export function customerStats(db: Db, businessId?: string) {
  const scope = businessId ? ' WHERE business_id = ?' : '';
  const params = businessId ? [businessId] : [];
  const one = (sql: string, extra: unknown[] = []) => Number(db.get(sql, [...params, ...extra] as never)?.c ?? 0);
  const byBusiness = businessId
    ? db.all('SELECT id, name FROM businesses WHERE id = ?', params as never)
    : db.all('SELECT id, name FROM businesses ORDER BY name');
  const perBusiness = byBusiness.map((b) => {
    const counts = db.get(
      `SELECT COUNT(*) AS total, COALESCE(SUM(marketing_eligible), 0) AS eligible,
              COALESCE(SUM(whatsapp_marketing_consent), 0) AS whatsapp, COALESCE(SUM(sms_marketing_consent), 0) AS sms
         FROM customers WHERE business_id = ?`,
      [b.id],
    );
    return {
      id: b.id, name: b.name, total: Number(counts?.total ?? 0), eligible: Number(counts?.eligible ?? 0),
      whatsapp: Number(counts?.whatsapp ?? 0), sms: Number(counts?.sms ?? 0),
    };
  });
  return {
    total: one(`SELECT COUNT(*) AS c FROM customers${scope}`),
    eligible: one(`SELECT COUNT(*) AS c FROM customers${scope ? `${scope} AND` : ' WHERE'} marketing_eligible = 1`),
    whatsapp: one(`SELECT COUNT(*) AS c FROM customers${scope ? `${scope} AND` : ' WHERE'} whatsapp_marketing_consent = 1 AND unsubscribed_at IS NULL`),
    sms: one(`SELECT COUNT(*) AS c FROM customers${scope ? `${scope} AND` : ' WHERE'} sms_marketing_consent = 1 AND unsubscribed_at IS NULL`),
    withBirthday: one(`SELECT COUNT(*) AS c FROM customers${scope ? `${scope} AND` : ' WHERE'} birth_month IS NOT NULL`),
    removed: one(`SELECT COUNT(*) AS c FROM customers${scope ? `${scope} AND` : ' WHERE'} unsubscribed_at IS NOT NULL`),
    withdrawalRequests: one(`SELECT COUNT(*) AS c FROM customer_withdrawals${scope}`),
    byBusiness: perBusiness,
  };
}

export function listWithdrawals(db: Db, businessId?: string, limit = 100) {
  const rows = db.all(
    `SELECT w.*, b.name AS business_name FROM customer_withdrawals w JOIN businesses b ON b.id = w.business_id
      ${businessId ? 'WHERE w.business_id = ?' : ''}
      ORDER BY w.created_at DESC LIMIT ${Math.min(Math.max(limit, 1), 500)}`,
    (businessId ? [businessId] : []) as never,
  );
  return rows.map((w) => ({
    id: w.id,
    businessId: w.business_id,
    businessName: w.business_name,
    customerId: w.customer_id,
    phone: w.phone_e164,
    noticeVersion: w.notice_version,
    noticeHash: w.notice_hash,
    source: w.source,
    createdAt: w.created_at,
    honouredAt: w.honoured_at,
    honouredBy: w.honoured_by,
  }));
}

/**
 * A spreadsheet cell must never be a formula. Excel and Sheets run anything that starts with =, +,
 * - or @, so those cells get an apostrophe in front. That also forces a +91 number to stay text
 * instead of turning into a number or an error.
 */
function csvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const text = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** A spreadsheet copy of the customer list, with per-channel evidence rather than one summary row. */
export function customersCsv(db: Db, businessId?: string): string {
  const rows = db.all(
    `SELECT c.*, b.name AS business_name FROM customers c JOIN businesses b ON b.id = c.business_id
      ${businessId ? 'WHERE c.business_id = ?' : ''}
      ORDER BY b.name, c.created_at`,
    (businessId ? [businessId] : []) as never,
  );
  const consents = db.all(
    `SELECT * FROM customer_consents ${businessId ? 'WHERE business_id = ?' : ''} ORDER BY created_at`,
    (businessId ? [businessId] : []) as never,
  );
  // Latest evidence per customer per channel. A later declined visit is real evidence and must win.
  const latest = new Map<string, Row>();
  for (const consent of consents) latest.set(`${consent.customer_id}|${consent.channel}`, consent);

  const header = [
    'Business', 'Customer ID', 'Name', 'Mobile', 'Birthday',
    'WhatsApp consent', 'WhatsApp consent at', 'WhatsApp version', 'WhatsApp wording', 'WhatsApp wording hash',
    'SMS consent', 'SMS consent at', 'SMS version', 'SMS wording', 'SMS wording hash',
    'Offer code', 'Code percent', 'Offer wording they were shown',
    'Optional notice', 'Marketing eligible', 'Removed', 'Removed at', 'Source', 'First captured',
  ];
  const lines = [header.join(',')];
  for (const row of rows) {
    const whatsapp = latest.get(`${row.id}|whatsapp`);
    const sms = latest.get(`${row.id}|sms`);
    const birthday = row.birth_month ? `${String(row.birth_day).padStart(2, '0')}/${String(row.birth_month).padStart(2, '0')}` : '';
    lines.push(
      [
        csvCell(row.business_name), csvCell(row.id), csvCell(row.full_name), csvCell(row.phone_e164), csvCell(birthday),
        csvCell(whatsapp ? (Number(whatsapp.granted) === 1 ? 'yes' : 'no') : 'not asked'),
        csvCell(whatsapp?.created_at), csvCell(whatsapp?.policy_version), csvCell(whatsapp?.policy_text), csvCell(whatsapp?.policy_hash),
        csvCell(sms ? (Number(sms.granted) === 1 ? 'yes' : 'no') : 'not asked'),
        csvCell(sms?.created_at), csvCell(sms?.policy_version), csvCell(sms?.policy_text), csvCell(sms?.policy_hash),
        csvCell(row.offer_code), csvCell(row.offer_percent),
        csvCell(whatsapp?.offer_text || sms?.offer_text || ''),
        csvCell(whatsapp?.notice_text || sms?.notice_text || ''),
        csvCell(Number(row.marketing_eligible) === 1 ? 'yes' : 'no'),
        csvCell(row.unsubscribed_at ? 'yes' : 'no'), csvCell(row.unsubscribed_at),
        csvCell(row.source), csvCell(row.created_at),
      ].join(','),
    );
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/**
 * A capture is cheap to repeat, so it is throttled per business and number, not per number alone:
 * five attempts on someone else's number must not lock them out of another business's list. The
 * caller bucket is generous because a queue of customers on one shop's wifi shares a public IP.
 */
const phoneHits = new Map<string, number[]>();
const ipHits = new Map<string, number[]>();
const withdrawHits = new Map<string, number[]>();
const withdrawByBusiness = new Map<string, number[]>();
const withdrawByNumber = new Map<string, number[]>();

function within(hits: Map<string, number[]>, key: string, windowMs: number, max: number): boolean {
  const now = Date.now();
  const list = (hits.get(key) || []).filter((t) => now - t < windowMs);
  if (list.length >= max) {
    hits.set(key, list);
    return false;
  }
  list.push(now);
  hits.set(key, list);
  if (hits.size > 5000) {
    for (const [k, v] of hits) if (!v.length || now - v[v.length - 1] > windowMs) hits.delete(k);
  }
  return true;
}

export function allowCapture(businessId: string, phone: string, callerKey: string): boolean {
  const perNumber = `${businessId}|${normalizeIndianMobile(phone) || phone}`;
  return within(phoneHits, perNumber, 60 * 60 * 1000, 5) && within(ipHits, callerKey, 60 * 60 * 1000, 200);
}

/**
 * Removal requests are throttled three ways. Per caller, so one device cannot loop; per business,
 * so nobody can walk a cafe's list in an evening; and per number, so one number cannot be flooded
 * with rows. The business cap is the one that matters: it makes emptying a list slow enough to see.
 */
export function allowWithdrawal(businessId: string, phone: string, callerKey: string): boolean {
  const numberKey = `${businessId}|${normalizeIndianMobile(phone) || phone}`;
  return (
    within(withdrawHits, callerKey, 60 * 60 * 1000, 60) &&
    within(withdrawByBusiness, businessId, 60 * 60 * 1000, 20) &&
    within(withdrawByNumber, numberKey, 60 * 60 * 1000, 5)
  );
}

export function resetCaptureThrottle(): void {
  phoneHits.clear();
  ipHits.clear();
  withdrawHits.clear();
  withdrawByBusiness.clear();
  withdrawByNumber.clear();
}
