import type { Db } from '../db';
import { badRequest, notFound } from '../lib/errors';
import { nowIso, uuid } from '../lib/ids';
import { stopCustomer } from './customers';

/**
 * The campaign layer, dry run only.
 *
 * The audience is not "everyone captured". A captured number is not marketing-eligible: only a ticked
 * box makes it eligible, and only for that channel, and anyone who asked to be removed is out. The
 * counts are built here, once, so the screen that shows "fifty numbers, six you may message" and the
 * preview that lists the six cannot disagree.
 */

export const CAMPAIGN_KINDS = ['festival', 'birthday', 'win_back', 'loyalty'] as const;
export type CampaignKind = (typeof CAMPAIGN_KINDS)[number];

export const KIND_LABEL: Record<CampaignKind, string> = {
  festival: 'Festival',
  birthday: 'Birthday',
  win_back: 'Win-back',
  loyalty: 'Loyalty',
};

export interface AudienceCounts {
  total: number;
  whatsappOnly: number;
  smsOnly: number;
  both: number;
  neither: number;
  /** Asked to be removed, whatever they ticked before. */
  removed: number;
  /** What this campaign can actually reach on WhatsApp today: consented, not removed. */
  reachable: number;
  /** Of the reachable, how many this kind can address: a birthday needs a birthday, a win-back needs
   *  a lapsed customer, a loyalty thank-you needs someone who actually came back. */
  forKind: number;
  kindNeedsBirthday: boolean;
  /** Win-back only: the window in days, and how many of the reachable are lapsed by it. */
  winbackDays: number;
  lapsed: number;
  /** Of the lapsed, how many have no recorded visit at all and are counted from when they were added. */
  lapsedWithoutVisit: number;
  /** Loyalty only: how many of the reachable have been captured more than once. */
  returning: number;
}

function num(value: unknown): number {
  return Number(value ?? 0);
}

export const DEFAULT_WINBACK_DAYS = 30;

export function winbackDays(db: Db, businessId: string): number {
  const row = db.get('SELECT winback_days FROM campaign_settings WHERE business_id = ?', [businessId]);
  const value = Number(row?.winback_days);
  return Number.isInteger(value) && value > 0 ? value : DEFAULT_WINBACK_DAYS;
}

export function setWinbackDays(db: Db, businessId: string, days: number) {
  if (!Number.isInteger(days) || days < 1 || days > 3650) throw badRequest('The win-back window is a whole number of days, 1 to 3650.');
  const now = nowIso();
  db.run(
    `INSERT INTO campaign_settings (business_id, winback_days, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (business_id) DO UPDATE SET winback_days = excluded.winback_days, updated_at = excluded.updated_at`,
    [businessId, days, now],
  );
  return days;
}

/**
 * Lapsed: the last recorded visit is older than the window. A capture is the only visit this product
 * records, so last_capture_at is it; a customer with no recorded visit counts as lapsed from when
 * they were added, and the count says how many of the audience are in that weaker group.
 */
function lapsedCutoff(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

export function audienceFor(db: Db, businessId: string, kind: CampaignKind, options: { lapsedDays?: number } = {}): AudienceCounts {
  const business = db.get('SELECT id FROM businesses WHERE id = ?', [businessId]);
  if (!business) throw notFound('Business not found.');
  const days = options.lapsedDays ?? winbackDays(db, businessId);
  const cutoff = lapsedCutoff(days);

  const row = db.get(
    `SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN unsubscribed_at IS NULL AND whatsapp_marketing_consent = 1 AND sms_marketing_consent = 1 THEN 1 ELSE 0 END) AS both_consent,
        SUM(CASE WHEN unsubscribed_at IS NULL AND whatsapp_marketing_consent = 1 AND sms_marketing_consent = 0 THEN 1 ELSE 0 END) AS wa_only,
        SUM(CASE WHEN unsubscribed_at IS NULL AND whatsapp_marketing_consent = 0 AND sms_marketing_consent = 1 THEN 1 ELSE 0 END) AS sms_only,
        SUM(CASE WHEN unsubscribed_at IS NULL AND whatsapp_marketing_consent = 0 AND sms_marketing_consent = 0 THEN 1 ELSE 0 END) AS neither,
        SUM(CASE WHEN unsubscribed_at IS NOT NULL THEN 1 ELSE 0 END) AS removed,
        SUM(CASE WHEN unsubscribed_at IS NULL AND whatsapp_marketing_consent = 1 THEN 1 ELSE 0 END) AS reachable,
        SUM(CASE WHEN unsubscribed_at IS NULL AND whatsapp_marketing_consent = 1 AND birth_day IS NOT NULL AND birth_month IS NOT NULL THEN 1 ELSE 0 END) AS reachable_birthday,
        SUM(CASE WHEN unsubscribed_at IS NULL AND whatsapp_marketing_consent = 1 AND COALESCE(last_capture_at, created_at) <= ? THEN 1 ELSE 0 END) AS lapsed,
        SUM(CASE WHEN unsubscribed_at IS NULL AND whatsapp_marketing_consent = 1 AND COALESCE(last_capture_at, created_at) <= ? AND last_capture_at IS NULL THEN 1 ELSE 0 END) AS lapsed_no_visit,
        SUM(CASE WHEN unsubscribed_at IS NULL AND whatsapp_marketing_consent = 1 AND capture_count > 1 THEN 1 ELSE 0 END) AS returning_count
       FROM customers WHERE business_id = ?`,
    [cutoff, cutoff, businessId],
  );

  const reachable = num(row?.reachable);
  const needsBirthday = kind === 'birthday';
  const lapsed = num(row?.lapsed);
  const returning = num(row?.returning_count);
  return {
    total: num(row?.total),
    whatsappOnly: num(row?.wa_only),
    smsOnly: num(row?.sms_only),
    both: num(row?.both_consent),
    neither: num(row?.neither),
    removed: num(row?.removed),
    reachable,
    forKind: needsBirthday ? num(row?.reachable_birthday) : kind === 'win_back' ? lapsed : kind === 'loyalty' ? returning : reachable,
    kindNeedsBirthday: needsBirthday,
    winbackDays: days,
    lapsed,
    lapsedWithoutVisit: num(row?.lapsed_no_visit),
    returning,
  };
}

export interface Recipient {
  id: string;
  name: string;
  phone: string;
  birthDay: number | null;
  birthMonth: number | null;
  offerCode: string | null;
  /** The discount this customer was promised. {{offer}} renders as this, never as the code. */
  offerPercent: number | null;
  lastSeenAt: string | null;
}

/** Everyone this campaign would address: WhatsApp consent, not removed, and a birthday if it needs one. */
export function recipientsFor(db: Db, businessId: string, kind: CampaignKind, limit = 200, options: { lapsedDays?: number } = {}): Recipient[] {
  const needsBirthday = kind === 'birthday';
  const days = options.lapsedDays ?? winbackDays(db, businessId);
  const cutoff = lapsedCutoff(days);
  // The label on each kind has to be the filter the query applies: a birthday campaign needs a
  // birthday, a win-back needs someone who has not been back inside the window, and a loyalty
  // thank-you needs someone who actually came back, which is a capture count above one.
  const filter =
    kind === 'birthday'
      ? 'AND birth_day IS NOT NULL AND birth_month IS NOT NULL'
      : kind === 'win_back'
        ? 'AND COALESCE(last_capture_at, created_at) <= ?'
        : kind === 'loyalty'
          ? 'AND capture_count > 1'
          : '';
  const params = kind === 'win_back' ? [businessId, cutoff] : [businessId];
  const rows = db.all(
    `SELECT id, full_name, phone_e164, birth_day, birth_month, offer_code, offer_percent, created_at
       FROM customers
      WHERE business_id = ?
        AND unsubscribed_at IS NULL
        AND whatsapp_marketing_consent = 1
        ${filter}
      ORDER BY created_at DESC
      LIMIT ${Math.min(Math.max(limit, 1), 500)}`,
    params,
  );
  return rows.map((r) => ({
    id: r.id as string,
    name: (r.full_name as string) || 'there',
    phone: r.phone_e164 as string,
    birthDay: r.birth_day === null ? null : Number(r.birth_day),
    birthMonth: r.birth_month === null ? null : Number(r.birth_month),
    offerCode: (r.offer_code as string) ?? null,
    offerPercent: r.offer_percent === null || r.offer_percent === undefined ? null : Number(r.offer_percent),
    lastSeenAt: (r.created_at as string) ?? null,
  }));
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The variables the captured data can actually fill, and nothing invented. */
export function renderMessage(body: string, input: { name: string; business: string; offer?: string | null; birthDay?: number | null; birthMonth?: number | null }): string {
  const birthday = input.birthDay && input.birthMonth ? `${input.birthDay} ${MONTHS[input.birthMonth - 1]}` : '';
  return body
    .replace(/\{\{\s*name\s*\}\}/gi, input.name)
    .replace(/\{\{\s*business\s*\}\}/gi, input.business)
    .replace(/\{\{\s*offer\s*\}\}/gi, input.offer || '')
    .replace(/\{\{\s*birthday\s*\}\}/gi, birthday)
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function listCampaigns(db: Db, businessId: string) {
  return db.all('SELECT * FROM campaigns WHERE business_id = ? ORDER BY created_at DESC', [businessId]).map((r) => ({
    id: r.id as string,
    businessId: r.business_id as string,
    kind: r.kind as CampaignKind,
    name: r.name as string,
    occasion: (r.occasion as string) ?? null,
    body: r.body as string,
    channel: r.channel as string,
    status: r.status as string,
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
  }));
}

export function createCampaign(db: Db, input: { businessId: string; kind: CampaignKind; name: string; occasion?: string | null; body: string; createdBy: string }) {
  if (!CAMPAIGN_KINDS.includes(input.kind)) throw badRequest('That is not a campaign kind.');
  const business = db.get('SELECT id, name FROM businesses WHERE id = ?', [input.businessId]);
  if (!business) throw notFound('Business not found.');
  if (!input.body.trim()) throw badRequest('A campaign needs a message.');
  const now = nowIso();
  const id = uuid();
  db.run(
    `INSERT INTO campaigns (id, business_id, kind, name, occasion, body, channel, status, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'whatsapp', 'draft', ?, ?, ?)`,
    [id, input.businessId, input.kind, input.name.trim(), input.occasion ?? null, input.body.trim(), input.createdBy, now, now],
  );
  return listCampaigns(db, input.businessId).find((c) => c.id === id)!;
}

export function campaignPreview(db: Db, campaignId: string) {
  const campaign = db.get('SELECT * FROM campaigns WHERE id = ?', [campaignId]);
  if (!campaign) throw notFound('Campaign not found.');
  const business = db.get('SELECT id, name FROM businesses WHERE id = ?', [campaign.business_id]);
  const kind = campaign.kind as CampaignKind;
  const audience = audienceFor(db, campaign.business_id as string, kind);
  const recipients = recipientsFor(db, campaign.business_id as string, kind);
  return {
    campaign: {
      id: campaign.id, kind, name: campaign.name, occasion: campaign.occasion, body: campaign.body,
      status: campaign.status, channel: campaign.channel,
    },
    business: { id: business?.id, name: business?.name },
    audience,
    count: audience.forKind,
    recipients: recipients.map((r) => ({
      ...r,
      rendered: renderMessage(campaign.body as string, {
        name: r.name, business: (business?.name as string) ?? '',
        offer: r.offerPercent === null ? null : `${r.offerPercent}%`,
        birthDay: r.birthDay, birthMonth: r.birthMonth,
      }),
    })),
  };
}

/**
 * The message balance and the queue.
 *
 * A wallet counts messages, not rupees: what a business buys is a number of messages at the price the
 * platform charges when it buys them, and a later price change must not rewrite what was already
 * bought. The queue records every intended send and why it cannot go, so a campaign can be examined
 * before a single message leaves. Nothing here sends.
 */

export const DEFAULT_MESSAGE_COST_PAISE = 78;

export function messageCostPaise(db: Db): number {
  const row = db.get("SELECT value FROM platform_settings WHERE key = 'whatsapp_message_cost_paise'");
  const value = Number(row?.value);
  return Number.isFinite(value) && value > 0 ? Math.round(value) : DEFAULT_MESSAGE_COST_PAISE;
}

export function walletFor(db: Db, businessId: string) {
  const business = db.get('SELECT id, name FROM businesses WHERE id = ?', [businessId]);
  if (!business) throw notFound('Business not found.');
  const wallet = db.get('SELECT * FROM whatsapp_wallets WHERE business_id = ?', [businessId]);
  const entries = db.all(
    'SELECT * FROM whatsapp_wallet_entries WHERE business_id = ? ORDER BY created_at DESC LIMIT 20',
    [businessId],
  );
  const cost = messageCostPaise(db);
  const balance = Number(wallet?.balance ?? 0);
  const queued = Number(
    db.get("SELECT COUNT(*) AS c FROM whatsapp_queue WHERE business_id = ? AND status = 'queued'", [businessId])?.c ?? 0,
  );
  const blocked = Number(
    db.get("SELECT COUNT(*) AS c FROM whatsapp_queue WHERE business_id = ? AND status = 'blocked'", [businessId])?.c ?? 0,
  );
  return {
    businessId,
    businessName: business.name,
    balance,
    costPaise: cost,
    balanceValuePaise: balance * cost,
    queued,
    blocked,
    entries: entries.map((e) => ({
      id: e.id, delta: Number(e.delta), balanceAfter: Number(e.balance_after), reason: e.reason,
      note: e.note ?? null, actorEmail: e.actor_email ?? null, createdAt: e.created_at,
    })),
  };
}

export function creditWallet(db: Db, input: { businessId: string; messages: number; actorEmail: string; note?: string | null }) {
  const business = db.get('SELECT id FROM businesses WHERE id = ?', [input.businessId]);
  if (!business) throw notFound('Business not found.');
  if (!Number.isInteger(input.messages) || input.messages === 0 || Math.abs(input.messages) > 100000) {
    throw badRequest('Add or remove a whole number of messages, between 1 and 100000.');
  }
  const now = nowIso();
  const wallet = db.get('SELECT * FROM whatsapp_wallets WHERE business_id = ?', [input.businessId]);
  const before = Number(wallet?.balance ?? 0);
  const after = before + input.messages;
  if (after < 0) throw badRequest('That would take the balance below zero.');
  if (wallet) {
    db.run('UPDATE whatsapp_wallets SET balance = ?, updated_at = ? WHERE business_id = ?', [after, now, input.businessId]);
  } else {
    db.run('INSERT INTO whatsapp_wallets (business_id, balance, created_at, updated_at) VALUES (?, ?, ?, ?)', [
      input.businessId, after, now, now,
    ]);
  }
  db.run(
    `INSERT INTO whatsapp_wallet_entries (id, business_id, delta, balance_after, reason, actor_email, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [uuid(), input.businessId, input.messages, after, input.messages > 0 ? 'top_up' : 'adjustment', input.actorEmail, input.note ?? null, now],
  );
  return walletFor(db, input.businessId);
}

/**
 * Turn a campaign into intended sends. Every recipient gets a queue row, and the row says whether it
 * would go or why it would not: the business is not connected to the WhatsApp Business Platform, or
 * there is no balance for it. Nothing is marked sent, and no balance is spent.
 */
export function queueCampaign(db: Db, campaignId: string, actorEmail: string) {
  const campaign = db.get('SELECT * FROM campaigns WHERE id = ?', [campaignId]);
  if (!campaign) throw notFound('Campaign not found.');
  const businessId = campaign.business_id as string;
  const business = db.get('SELECT id, name FROM businesses WHERE id = ?', [businessId]);
  const connection = db.get('SELECT * FROM whatsapp_connections WHERE business_id = ?', [businessId]);
  const connected = connection?.status === 'connected';
  const cost = messageCostPaise(db);
  const balance = Number(db.get('SELECT balance FROM whatsapp_wallets WHERE business_id = ?', [businessId])?.balance ?? 0);

  const preview = campaignPreview(db, campaignId);
  // Any row at all, blocked ones included: the queue is the record of what this campaign would do,
  // and queueing it twice would double-count the same people.
  const existing = db.get("SELECT COUNT(*) AS c FROM whatsapp_queue WHERE campaign_id = ?", [campaignId]);
  if (Number(existing?.c ?? 0) > 0) {
    // Queueing twice would double-count the same people; the queue is a record, not a tap target.
    throw badRequest('This campaign is already queued. Look at the queue below.');
  }

  const now = nowIso();
  let queued = 0;
  let blocked = 0;
  let remaining = balance;
  for (const r of preview.recipients) {
    let status = 'queued';
    let reason: string | null = null;
    if (!connected) {
      status = 'blocked';
      reason = 'The business is not connected to the WhatsApp Business Platform.';
    } else if (remaining <= 0) {
      status = 'blocked';
      reason = 'No message balance left for this business.';
    }
    if (status === 'queued') {
      queued += 1;
      remaining -= 1;
    } else {
      blocked += 1;
    }
    db.run(
      `INSERT INTO whatsapp_queue (id, business_id, campaign_id, customer_id, phone, rendered, status, reason, cost_paise, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [uuid(), businessId, campaignId, r.id, r.phone, r.rendered, status, reason, cost, now, now],
    );
  }
  db.run("UPDATE campaigns SET status = 'queued', updated_at = ? WHERE id = ?", [now, campaignId]);

  return {
    queued,
    blocked,
    costPaise: cost,
    wouldSpendPaise: queued * cost,
    balance,
    balanceAfter: remaining,
    connected,
    businessName: business?.name ?? null,
    rows: queueForCampaign(db, campaignId),
  };
}

export function queueForCampaign(db: Db, campaignId: string) {
  return db
    .all(
      `SELECT q.*, c.unsubscribed_at AS customer_unsubscribed_at
         FROM whatsapp_queue q LEFT JOIN customers c ON c.id = q.customer_id
        WHERE q.campaign_id = ? ORDER BY q.created_at, q.id`,
      [campaignId],
    )
    .map((r) => ({
    id: r.id as string,
    phone: r.phone as string,
    rendered: r.rendered as string,
    status: r.status as string,
    reason: (r.reason as string) ?? null,
    costPaise: Number(r.cost_paise),
    createdAt: r.created_at as string,
    markedSentAt: (r.marked_sent_at as string) ?? null,
    markedSentBy: (r.marked_sent_by as string) ?? null,
    replyNote: (r.reply_note as string) ?? null,
    repliedAt: (r.replied_at as string) ?? null,
    /** True once the customer has asked to stop, so the row can say so instead of offering it again. */
    stopped: Boolean(r.customer_unsubscribed_at),
  }));
}

/**
 * Records that the operator sent one queue row from their own WhatsApp, or clears it.
 *
 * This is deliberately not called "sent": TapGrow has no way to know a message arrived, and a
 * record that claims more than it can see is how an operator ends up apologising to a customer.
 */
export function markQueueRowSent(db: Db, campaignId: string, rowId: string, actorEmail: string, sent: boolean) {
  const row = db.get('SELECT id, campaign_id FROM whatsapp_queue WHERE id = ? AND campaign_id = ?', [rowId, campaignId]);
  if (!row) throw badRequest('That queue row is not on this campaign.');
  const now = nowIso();
  if (sent) {
    db.run('UPDATE whatsapp_queue SET marked_sent_at = ?, marked_sent_by = ?, updated_at = ? WHERE id = ?', [now, actorEmail, now, rowId]);
  } else {
    db.run('UPDATE whatsapp_queue SET marked_sent_at = NULL, marked_sent_by = NULL, updated_at = ? WHERE id = ?', [now, rowId]);
  }
  return queueForCampaign(db, campaignId);
}

/** Records that someone answered, and what they said, against the row it came from. */
export function setQueueReplyNote(db: Db, campaignId: string, rowId: string, note: string) {
  const row = db.get('SELECT id FROM whatsapp_queue WHERE id = ? AND campaign_id = ?', [rowId, campaignId]);
  if (!row) throw badRequest('That queue row is not on this campaign.');
  const now = nowIso();
  const trimmed = note.trim().slice(0, 300);
  if (trimmed) {
    db.run('UPDATE whatsapp_queue SET reply_note = ?, replied_at = ?, updated_at = ? WHERE id = ?', [trimmed, now, now, rowId]);
  } else {
    db.run('UPDATE whatsapp_queue SET reply_note = NULL, replied_at = NULL, updated_at = ? WHERE id = ?', [now, rowId]);
  }
  return queueForCampaign(db, campaignId);
}

/**
 * Records that the customer asked to stop, from the queue row where the operator saw the reply.
 *
 * This sets the customer's own flag through stopCustomer, so every count on the campaign screen
 * follows immediately. A stop that only wrote a note here would leave the person in the reachable
 * numbers, which is the one thing this must never do.
 */
export function stopFromQueueRow(db: Db, campaignId: string, rowId: string, actor: { id: string; email: string }, note: string) {
  const row = db.get('SELECT id, customer_id, business_id FROM whatsapp_queue WHERE id = ? AND campaign_id = ?', [rowId, campaignId]);
  if (!row) throw badRequest('That queue row is not on this campaign.');
  const customer = stopCustomer(db, String(row.customer_id), actor, note || 'asked to stop, read on the operator\'s phone');
  return { customer, rows: queueForCampaign(db, campaignId) };
}
