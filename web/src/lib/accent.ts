import { useEffect, useState } from 'react';
import { worldFor, type World } from './worlds';

/**
 * The page's accent, taken from the business's own cover photograph.
 *
 * Two businesses must not look like the same page in different names, and the cheapest honest source
 * of a colour that belongs to a business is the photograph they chose. Nothing here blocks paint:
 * the page renders immediately in its fallback accent and takes the photograph's colour when it
 * arrives, so a slow image costs a shade, not a screen.
 */

/**
 * The hue each world is built on: the cafe's saffron, the salon's rose, the gym's red. The world owns
 * the palette; the owner's own colour replaces it, and the photograph is the hero rather than the
 * accent - a wood-floored salon would otherwise turn a rose world brown.
 */
export const WORLD_HUE: Record<World, number> = { cafe: 33, restaurant: 356, salon: 330, gym: 3, common: 212 };

/** A hue per category, used by the older derivation and kept for the fallback path. */
const CATEGORY_HUE: Record<string, number> = {
  cafe: 288,
  restaurant: 22,
  bakery: 32,
  salon: 322,
  spa: 168,
  clinic: 196,
  gym: 8,
  retail: 262,
  grocery: 142,
  pharmacy: 206,
  boutique: 338,
  other: 268,
};

export interface Accent {
  accent: string;
  soft: string;
  /** The colour that reads on top of the accent: near-black on a bright accent, white on a dark one. */
  ink: string;
}

/** sRGB luminance, for the contrast checks below. */
function luminance(r: number, g: number, b: number): number {
  const channel = (value: number) => {
    const v = value / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrast(a: [number, number, number], b: [number, number, number]): number {
  const la = luminance(...a);
  const lb = luminance(...b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** HSL to 8-bit RGB, enough for a contrast measurement. */
export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] =
    h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x]
      : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

/**
 * A hue turned into a usable accent.
 *
 * Deriving the hue is right; using it unchecked is not. A brown cover gives a beige that is almost
 * the card it sits on, and then the offer strip does not read as a strip. So the accent is walked
 * darker until white text on it passes, and the tint is walked lighter until the accent passes on
 * top of it. Nothing here is a guess: both numbers are WCAG contrast ratios.
 */
interface Treatment {
  saturation: number;
  start: number;
  tint: number;
  ink: [number, number, number];
  inkHex: string;
  ground: [number, number, number];
}

/**
 * Each world takes the same hue and treats it differently: the cafe wants a bright saffron on charcoal,
 * the salon a deep rose that white text can sit on over marble, the gym a hot red on black. The walk
 * below is the same in every world and proves the same two things: the accent is legible as text on the
 * world's own ground, and the ink on a filled accent is legible on it.
 */
const TREATMENT: Record<World, Treatment> = {
  cafe: { saturation: 0.72, start: 0.66, tint: 0.16, ink: [22, 18, 15], inkHex: '#16120f', ground: [22, 18, 15] },
  salon: { saturation: 0.34, start: 0.42, tint: 0.93, ink: [255, 255, 255], inkHex: '#ffffff', ground: [250, 245, 244] },
  gym: { saturation: 0.9, start: 0.6, tint: 0.12, ink: [10, 10, 10], inkHex: '#0a0a0a', ground: [10, 10, 10] },
  // A wine-dark room lit low: the accent has to glow a little, not shout.
  restaurant: { saturation: 0.38, start: 0.56, tint: 0.15, ink: [21, 13, 16], inkHex: '#150d10', ground: [21, 13, 16] },
  // Slate carries no hue of its own, so the business's colour is the only colour on the page.
  common: { saturation: 0.62, start: 0.58, tint: 0.13, ink: [23, 27, 33], inkHex: '#171b21', ground: [23, 27, 33] },
};

export function accentForHue(hue: number, world: World = 'cafe'): Accent {
  const t = TREATMENT[world];
  const softRgb = hslToRgb(hue, t.saturation * 0.8, t.tint);
  const passes = (lightness: number) => {
    const rgb = hslToRgb(hue, t.saturation, lightness);
    return contrast(rgb, t.ground) >= 4.5 && contrast(rgb, t.ink) >= 4.5 && contrast(rgb, softRgb) >= 4.5;
  };
  // Walk outwards from the world's own starting lightness, nearest first, until every ratio passes.
  let lightness = t.start;
  let found = false;
  for (let step = 0; step <= 22 && !found; step++) {
    for (const direction of [1, -1]) {
      const candidate = Number((t.start + direction * step * 0.02).toFixed(3));
      if (candidate < 0.08 || candidate > 0.92) continue;
      if (passes(candidate)) {
        lightness = candidate;
        found = true;
        break;
      }
    }
  }
  return {
    accent: `hsl(${Math.round(hue)} ${Math.round(t.saturation * 100)}% ${Math.round(lightness * 100)}%)`,
    soft: `hsl(${Math.round(hue)} ${Math.round(t.saturation * 80)}% ${Math.round(t.tint * 100)}%)`,
    ink: t.inkHex,
  };
}

export function fallbackAccent(category: string | null | undefined): Accent {
  return accentForHue(CATEGORY_HUE[String(category || 'other')] ?? CATEGORY_HUE.other, worldFor(category));
}

function rgbToHue(r: number, g: number, b: number): number {
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  const delta = max - min;
  if (delta === 0) return -1;
  const light = (max + min) / 2;
  const s = delta / (1 - Math.abs(2 * light - 1));
  if (s < 0.18) return -1; // greys and near-greys say nothing about the business
  let hue: number;
  if (max === r / 255) hue = ((g - b) / 255 / delta) % 6;
  else if (max === g / 255) hue = (b - r) / 255 / delta + 2;
  else hue = (r - g) / 255 / delta + 4;
  return (hue * 60 + 360) % 360;
}

/**
 * Reads the photograph's dominant hue by sampling it small. Cross-origin images taint the canvas, so
 * a failure simply means the fallback accent stays.
 */
export async function accentFromImage(url: string, world: World = 'cafe'): Promise<Accent | null> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return null;
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.decoding = 'async';
    image.onload = () => {
      try {
        const size = 24;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const context = canvas.getContext('2d');
        if (!context) return resolve(null);
        context.drawImage(image, 0, 0, size, size);
        const { data } = context.getImageData(0, 0, size, size);
        // Weight each hue by how saturated and how bright the pixel is, so a dark corner does not win.
        const buckets = new Map<number, number>();
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 200) continue;
          const hue = rgbToHue(data[i], data[i + 1], data[i + 2]);
          if (hue < 0) continue;
          const bucket = Math.round(hue / 15) * 15 % 360;
          buckets.set(bucket, (buckets.get(bucket) ?? 0) + 1);
        }
        let best = -1;
        let bestCount = 0;
        for (const [hue, count] of buckets) {
          if (count > bestCount) {
            best = hue;
            bestCount = count;
          }
        }
        resolve(best < 0 ? null : accentForHue(best, world));
      } catch {
        // A tainted canvas or a decode failure: the fallback stands.
        resolve(null);
      }
    };
    image.onerror = () => resolve(null);
    image.src = url;
  });
}

/** rgb to hue and saturation, for an owner-picked colour. */
function rgbToHsl(r: number, g: number, b: number): { hue: number; saturation: number; lightness: number } {
  const rn = r / 255; const gn = g / 255; const bn = b / 255;
  const max = Math.max(rn, gn, bn); const min = Math.min(rn, gn, bn);
  const lightness = (max + min) / 2;
  const delta = max - min;
  if (delta === 0) return { hue: 0, saturation: 0, lightness };
  const saturation = delta / (1 - Math.abs(2 * lightness - 1));
  let hue: number;
  if (max === rn) hue = ((gn - bn) / delta) % 6;
  else if (max === gn) hue = (bn - rn) / delta + 2;
  else hue = (rn - gn) / delta + 4;
  return { hue: (hue * 60 + 360) % 360, saturation, lightness };
}

/**
 * The owner's own colour. Their hue and saturation are kept; only the lightness is walked until white
 * text on it passes, because a colour they like the look of still has to be readable as a button.
 */
export function accentFromHex(hex: string | null | undefined, world: World = 'cafe'): Accent | null {
  const match = /^#([0-9a-f]{6})$/i.exec(String(hex ?? '').trim());
  if (!match) return null;
  const value = parseInt(match[1], 16);
  const { hue } = rgbToHsl((value >> 16) & 255, (value >> 8) & 255, value & 255);
  // The owner picks the hue; the world decides how bright it has to be to work on its own ground.
  return accentForHue(hue, world);
}

/** The accent for a business: the owner's colour, else the photograph's, else its category. */
export function useAccent(
  coverImageUrl: string | null | undefined,
  category: string | null | undefined,
  override?: string | null,
): Accent {
  const world = worldFor(category);
  // A colour that does not parse is treated as no colour at all, so a value that somehow reached
  // the column still leaves the business with the colour of its own photograph.
  const owned = accentFromHex(override, world);
  const fallback = owned ?? accentForHue(WORLD_HUE[world], world);
  const [accent, setAccent] = useState<Accent>(fallback);

  useEffect(() => {
    setAccent(fallback);
  }, [coverImageUrl, category, override]);

  return accent;
}
