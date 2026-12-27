import { createHash } from 'node:crypto';

/**
 * The exact words a customer is asked to agree to, and the version they belong to.
 *
 * RULE: never edit a line in CHANNELS or the NOTICE without bumping CONSENT_POLICY_VERSION. Every
 * consent row stores its own copy of both strings plus a hash over them, so an agreement made under
 * an older version still reads correctly after the wording changes. Editing the text in place and
 * keeping the version would silently rewrite what people agreed to, which destroys the only
 * evidence that a message was allowed.
 *
 * The customer is shown exactly these strings: the page fetches them from /api/public/consent rather
 * than keeping its own copy, so what is displayed and what is stored cannot drift.
 */

export type ConsentChannel = 'whatsapp' | 'sms';

export const CONSENT_CHANNELS: ConsentChannel[] = ['whatsapp', 'sms'];

export interface ConsentChannelCopy {
  channel: ConsentChannel;
  label: string;
  text: string;
}

export const CONSENT_POLICY_VERSION = '2026-12-27.2';

const CHANNELS: ConsentChannelCopy[] = [
  {
    channel: 'whatsapp',
    label: 'WhatsApp',
    text: 'Yes, this business may message me on WhatsApp with offers, festival greetings and reminders. I can ask them to stop at any time.',
  },
  {
    channel: 'sms',
    label: 'SMS',
    text: 'Yes, this business may message me by SMS with offers, festival greetings and reminders. I can ask them to stop at any time.',
  },
];

/** Shown beside both boxes. Stored with every consent row, because "it was optional" is part of the evidence. */
export const CONSENT_NOTICE =
  'Both boxes are optional. Leaving them unticked changes nothing about this page, and the business can still contact you about an order you place with them.';

export const WITHDRAWAL_POLICY_VERSION = '2026-12-27.1';

export const WITHDRAWAL_NOTICE =
  'Ask this business to stop sending you offers. It stops every offer message from this business on every channel, and you can be added again only if you ask them.';

export interface ConsentPolicy {
  version: string;
  notice: string;
  channels: ConsentChannelCopy[];
  withdrawal: { version: string; notice: string };
}

export function consentPolicy(): ConsentPolicy {
  return {
    version: CONSENT_POLICY_VERSION,
    notice: CONSENT_NOTICE,
    channels: CHANNELS.map((c) => ({ ...c })),
    withdrawal: { version: WITHDRAWAL_POLICY_VERSION, notice: WITHDRAWAL_NOTICE },
  };
}

export function consentCopy(channel: ConsentChannel): ConsentChannelCopy {
  const found = CHANNELS.find((c) => c.channel === channel);
  if (!found) throw new Error(`Unknown consent channel: ${channel}`);
  return found;
}

/**
 * The hash binds the channel wording and the optional notice together, because both were on screen
 * when the box was ticked. Change either one and the hash changes, which is the point.
 */
export function consentHash(text: string, notice: string = CONSENT_NOTICE, offer: string = ''): string {
  // The offer joins the hash only when there is one, so a business without an offer keeps producing
  // exactly the hashes it produced before the offer existed.
  const parts = offer ? [text, notice, offer] : [text, notice];
  return createHash('sha256').update(parts.join('\n\n'), 'utf8').digest('hex');
}

export function withdrawalHash(notice: string = WITHDRAWAL_NOTICE): string {
  return createHash('sha256').update(notice, 'utf8').digest('hex');
}
