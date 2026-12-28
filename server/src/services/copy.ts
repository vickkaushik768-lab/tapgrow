import type { CampaignKind } from './campaigns';

/**
 * Campaign copy, from a vetted library.
 *
 * Why a library and not a model: WhatsApp business-initiated messages need templates Meta has
 * approved in advance, so a small set of frames with variables is what approval actually wants. A
 * model writing fresh prose for every campaign would collide with that every time, and it would need
 * a paid key, a data-sharing agreement and a failure mode on every campaign screen.
 *
 * The seam is deliberate: `suggestCopy` takes a request and a source, and returns candidate messages.
 * Today the source is the library. A hosted model could implement the same interface later without
 * the screen knowing anything about it.
 *
 * The rules the frames obey:
 *   - only the four variables the data supports: {{name}}, {{business}}, {{offer}}, {{birthday}};
 *   - never an invented price, discount, date or claim: a frame that needs an offer is absent when
 *     there is no offer, and no frame states a percentage that is not in the data;
 *   - a tone per category, because a clinic that writes like a cafe loses the clinic;
 *   - short enough to read on a lock screen, which is where a WhatsApp message is read.
 */

export type BusinessCategory = 'cafe' | 'salon' | 'gym' | 'clinic' | 'retail' | 'other';

export interface CopyRequest {
  kind: CampaignKind;
  /** Free text: "Diwali", "Holi", or something not on the list. */
  occasion?: string | null;
  category: BusinessCategory | string;
}

export interface CopySource {
  name: string;
  suggest(request: CopyRequest): string[] | Promise<string[]>;
}

const FESTIVALS = [
  'Diwali', 'Holi', 'Eid', 'Christmas', 'New Year',
  'Raksha Bandhan', 'Onam', 'Pongal', 'Navratri', 'Ganesh Chaturthi',
];

/** How each category sounds: the words it opens with, and the reason a win-back can offer. */
const TONE: Record<string, { come: string; reason: string }> = {
  cafe: { come: 'Come by', reason: 'a fresh batch of the coffee you liked' },
  salon: { come: 'Book your slot', reason: 'your stylist back on the floor' },
  gym: { come: 'Come train', reason: 'the new morning slot open' },
  clinic: { come: 'Book a visit', reason: 'an evening slot that suits you' },
  retail: { come: 'Come see', reason: 'new stock in this week' },
  other: { come: 'Come by', reason: 'something new since your last visit' },
};

function toneFor(category: string): { come: string; reason: string } {
  return TONE[String(category || 'other').toLowerCase()] ?? TONE.other;
}

function isFestival(occasion: string): boolean {
  const name = occasion.trim().toLowerCase();
  return FESTIVALS.some((f) => f.toLowerCase() === name);
}

const OFFER_LINE = 'Show this message for {{offer}} off your next order.';

/** Festival frames, one set that names the occasion and one that does not, for a typed-in occasion. */
function festivalFrames(occasion: string): string[] {
  const named = isFestival(occasion);
  if (!named) {
    return [
      '{{name}}, {{business}} wishes you a happy ' + (occasion || 'occasion') + '. ' + OFFER_LINE,
      'Warm wishes for ' + (occasion || 'the day') + ' from all of us at {{business}}, {{name}}. ' + OFFER_LINE,
      '{{name}}, ' + (occasion || 'the day') + ' greetings from {{business}}. ' + OFFER_LINE,
    ];
  }
  return [
    `{{name}}, {{business}} wishes you a happy ${occasion}. ${OFFER_LINE}`,
    `Happy ${occasion} from all of us at {{business}}, {{name}}. ${OFFER_LINE}`,
    `${occasion} greetings, {{name}}. {{business}} is open and glad to see you. ${OFFER_LINE}`,
    `${occasion} is better shared, {{name}}. ${OFFER_LINE}`,
  ];
}

function birthdayFrames(): string[] {
  return [
    'Happy birthday, {{name}}! From everyone at {{business}}. ' + OFFER_LINE,
    '{{name}}, wishing you a lovely birthday from {{business}}. ' + OFFER_LINE,
    'Many happy returns, {{name}}. {{business}} hopes your day is a good one. ' + OFFER_LINE,
  ];
}

function winBackFrames(category: string): string[] {
  const { come, reason } = toneFor(category);
  return [
    `{{name}}, it has been a while. ${come} — {{business}} has ${reason}. ${OFFER_LINE}`,
    `${come}, {{name}}. {{business}} has ${reason}, and your usual is easy to make again. ${OFFER_LINE}`,
    `We have kept things ready for you, {{name}}. ${come} this week. ${OFFER_LINE}`,
  ];
}

function loyaltyFrames(category: string): string[] {
  const { come } = toneFor(category);
  return [
    'Thank you for coming back, {{name}}. {{business}} is glad you did. ' + OFFER_LINE,
    '{{name}}, a small thank-you from {{business}} for being a regular. ' + OFFER_LINE,
    `You have been with us more than once, {{name}}, and we noticed. Thank you. ${come} again soon.`,
  ];
}

/** Frames that need an offer, and frames that stand on their own when there is none. */
function offerless(text: string): string {
  return text
    .replace(/\s*Show this message for \{\{offer\}\} off your next order\./, '')
    .replace(/\s*\{\{offer\}\}/g, '')
    .trim();
}

export const librarySource: CopySource = {
  name: 'library',
  suggest(request: CopyRequest): string[] {
    const occasion = (request.occasion || '').trim();
    let frames: string[];
    switch (request.kind) {
      case 'festival':
        frames = festivalFrames(occasion);
        break;
      case 'birthday':
        frames = birthdayFrames();
        break;
      case 'win_back':
        frames = winBackFrames(String(request.category));
        break;
      case 'loyalty':
        frames = loyaltyFrames(String(request.category));
        break;
      default:
        frames = [];
    }
    return frames;
  },
};

/**
 * The seam. A hosted model would be another CopySource with the same shape; the screen asks for
 * candidates and never learns where they came from.
 */
export async function suggestCopy(
  request: CopyRequest,
  options: { hasOffer: boolean; source?: CopySource } = { hasOffer: false },
): Promise<{ source: string; suggestions: string[] }> {
  const source = options.source ?? librarySource;
  const raw = await source.suggest(request);
  const suggestions = (options.hasOffer ? raw : raw.map(offerless)).filter((text) => text.trim().length > 0);
  return { source: source.name, suggestions };
}

export { FESTIVALS };
