import { describe, expect, it } from 'vitest';
import { suggestCopy, librarySource, FESTIVALS } from '../../server/src/services/copy';

/**
 * The copy library and its seam. What matters: a frame never invents a discount the business has not
 * set, the only thing that changes between two businesses on the same frame is the variables, and a
 * hosted model could be dropped in behind the same function without the screen knowing.
 */

describe('campaign copy', () => {
  it('hides every frame that needs an offer when the business has none', async () => {
    const withOffer = await suggestCopy({ kind: 'festival', occasion: 'Diwali', category: 'cafe' }, { hasOffer: true });
    expect(withOffer.suggestions.length).toBeGreaterThan(0);
    expect(withOffer.suggestions.some((s) => s.includes('{{offer}}'))).toBe(true);

    const withoutOffer = await suggestCopy({ kind: 'festival', occasion: 'Diwali', category: 'cafe' }, { hasOffer: false });
    expect(withoutOffer.suggestions.length).toBeGreaterThan(0);
    for (const suggestion of withoutOffer.suggestions) {
      expect(suggestion).not.toContain('{{offer}}');
      expect(suggestion.toLowerCase()).not.toContain('off your next order');
      expect(suggestion).not.toMatch(/\d+\s*%/);
    }
  });

  it('changes nothing but the variables between two businesses on the same frame', async () => {
    const a = await suggestCopy({ kind: 'birthday', category: 'salon' }, { hasOffer: true });
    const b = await suggestCopy({ kind: 'birthday', category: 'salon' }, { hasOffer: true });
    expect(a.suggestions).toEqual(b.suggestions);

    const render = (template: string, business: string) =>
      template.replace(/\{\{\s*business\s*\}\}/gi, business).replace(/\{\{\s*name\s*\}\}/gi, 'Asha');
    const one = render(a.suggestions[0], 'Bloom Studio');
    const two = render(a.suggestions[0], 'Sharma Salon');
    expect(one).not.toBe(two);
    expect(one.replace('Bloom Studio', 'Sharma Salon')).toBe(two);
  });

  it('knows the festivals an Indian small business actually sends, and takes a typed one', async () => {
    for (const occasion of FESTIVALS) {
      const res = await suggestCopy({ kind: 'festival', occasion, category: 'retail' }, { hasOffer: true });
      expect(res.suggestions.length, occasion).toBeGreaterThan(0);
      expect(res.suggestions[0]).toContain(occasion);
    }
    const typed = await suggestCopy({ kind: 'festival', occasion: 'Bihar Diwas', category: 'cafe' }, { hasOffer: false });
    expect(typed.suggestions.length).toBeGreaterThan(0);
    expect(typed.suggestions[0]).toContain('Bihar Diwas');
  });

  it('gives each category its own voice, and the four kinds different jobs', async () => {
    const cafe = await suggestCopy({ kind: 'win_back', category: 'cafe' }, { hasOffer: false });
    const clinic = await suggestCopy({ kind: 'win_back', category: 'clinic' }, { hasOffer: false });
    expect(cafe.suggestions).not.toEqual(clinic.suggestions);

    for (const kind of ['festival', 'birthday', 'win_back', 'loyalty'] as const) {
      const res = await suggestCopy({ kind, occasion: 'Diwali', category: 'gym' }, { hasOffer: true });
      expect(res.suggestions.length, kind).toBeGreaterThan(0);
    }
  });

  it('can be fed by another source without the caller changing', async () => {
    const model = {
      name: 'test-model',
      suggest: () => ['{{name}}, hello from {{business}}.'],
    };
    const res = await suggestCopy({ kind: 'festival', occasion: 'Diwali', category: 'cafe' }, { hasOffer: false, source: model });
    expect(res.source).toBe('test-model');
    expect(res.suggestions).toEqual(['{{name}}, hello from {{business}}.']);

    const lib = await suggestCopy({ kind: 'festival', occasion: 'Diwali', category: 'cafe' }, { hasOffer: false });
    expect(lib.source).toBe(librarySource.name);
  });
});
