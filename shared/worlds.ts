/**
 * The world a business's page is built in, and the words that world uses.
 *
 * One copy, imported by the server and by the page, because the offer sentence an owner previews,
 * the sentence a customer reads and the sentence stored against their consent have to be the same
 * sentence. Two copies of this list would drift and the drift would end up in consent evidence.
 */
export type World = 'cafe' | 'restaurant' | 'salon' | 'gym' | 'common';

const WORLD_BY_CATEGORY: Record<string, World> = {
  cafe: 'cafe',
  bakery: 'cafe',
  restaurant: 'restaurant',
  salon: 'salon',
  spa: 'salon',
  gym: 'gym',
  // Everything else - a coaching centre, a clinic, a boutique, a repair shop - is the common world,
  // which is why it carries more businesses than any other and has to be the least embarrassing.
  clinic: 'common',
  boutique: 'common',
  retail: 'common',
  grocery: 'common',
  pharmacy: 'common',
  education: 'common',
  other: 'common',
};

export function worldFor(category: string | null | undefined): World {
  return WORLD_BY_CATEGORY[String(category || 'other')] ?? 'common';
}

/** The world for a business row: an explicit world wins, otherwise its category's. */
export function worldForRow(row: { theme_world?: string | null; themeWorld?: string | null; category?: string | null } | null | undefined): World {
  const chosen = row?.theme_world ?? row?.themeWorld ?? null;
  if (chosen === 'cafe' || chosen === 'restaurant' || chosen === 'salon' || chosen === 'gym' || chosen === 'common') return chosen;
  return worldFor(row?.category ?? null);
}

export interface WorldWords {
  /** The section heading for whatever the business lists: a menu, a price list, a membership. */
  menu: string;
  /** The stat label for how many things they list. */
  items: string;
  itemsOne: string;
  /** The stat label for the page count when the owner has not given a number. */
  pages: string;
  pagesOne: string;
  /** The tail of the coupon line, after the percentage. Used by the page and by the server. */
  offer: string;
  /** The stat label for the year the business started. */
  founded: string;
}

const WORDS: Record<World, WorldWords> = {
  cafe: { menu: 'Menu', items: 'dishes on the menu', itemsOne: 'dish on the menu', pages: 'menu pages', pagesOne: 'menu page', offer: 'off your next order', founded: 'serving since' },
  restaurant: { menu: 'Menu', items: 'dishes on the menu', itemsOne: 'dish on the menu', pages: 'menu pages', pagesOne: 'menu page', offer: 'off your next order', founded: 'serving since' },
  salon: { menu: 'Price list', items: 'services', itemsOne: 'service', pages: 'price list pages', pagesOne: 'price list page', offer: 'off your next visit', founded: 'since' },
  gym: { menu: 'Membership', items: 'programmes', itemsOne: 'programme', pages: 'programme pages', pagesOne: 'programme page', offer: 'off your membership', founded: 'training since' },
  common: { menu: 'Prices', items: 'listed', itemsOne: 'listed', pages: 'pages', pagesOne: 'page', offer: 'off your next visit', founded: 'since' },
};

export function wordsFor(world: World): WorldWords {
  return WORDS[world];
}

export const WORLD_LABEL: Record<World, string> = {
  cafe: 'Warm room',
  restaurant: 'Evening room',
  salon: 'Soft light',
  gym: 'Hard edge',
  common: 'Clean slate',
};
