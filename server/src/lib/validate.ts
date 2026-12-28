import { z } from 'zod';

const BLOCKED_PROTOCOLS = ['javascript:', 'data:', 'file:', 'vbscript:', 'blob:'];

export function normalizeUrl(input: string): string {
  const raw = input.trim();
  if (!raw) throw new Error('URL is empty.');
  if (BLOCKED_PROTOCOLS.some((p) => raw.toLowerCase().startsWith(p))) {
    throw new Error('That link type is not allowed.');
  }
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    throw new Error('That does not look like a web address.');
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only http and https links are allowed.');
  if (url.username || url.password) throw new Error('Links with embedded credentials are not allowed.');
  if (!url.hostname.includes('.') || url.hostname.endsWith('.')) throw new Error('That does not look like a web address.');
  if (url.hostname === 'localhost') throw new Error('Local addresses are not allowed.');
  url.hash = '';
  return url.toString();
}

export const externalUrl = z
  .string()
  .trim()
  .min(1, 'Required')
  .max(2048)
  .transform((v, ctx) => {
    try {
      return normalizeUrl(v);
    } catch (err) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: (err as Error).message });
      return z.NEVER;
    }
  });

const GOOGLE_REVIEW_HOSTS = [
  'google.com',
  'www.google.com',
  'g.page',
  'search.google.com',
  'maps.google.com',
  'maps.app.goo.gl',
  'goo.gl',
];

export const googleReviewUrl = externalUrl.refine((value) => {
  try {
    const host = new URL(value).hostname.toLowerCase();
    return GOOGLE_REVIEW_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
}, 'Paste the Google review link from your Google Business Profile (it should start with g.page, google.com or maps.app.goo.gl).');

export const phoneNumber = z
  .string()
  .trim()
  .transform((v) => v.replace(/[^\d+]/g, ''))
  .refine((v) => /^\+?\d{7,15}$/.test(v), 'Enter a valid phone number with country code.');

export const whatsappNumber = z
  .string()
  .trim()
  .transform((v) => v.replace(/[^\d+]/g, '').replace(/^\+/, ''))
  .refine((v) => /^\d{7,15}$/.test(v), 'Enter the WhatsApp number with country code, digits only.');

export const CATEGORIES = [
  'cafe',
  'restaurant',
  'salon',
  'hotel',
  'retail',
  'clinic',
  'gym',
  'other',
] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABELS: Record<Category, string> = {
  cafe: 'Cafe',
  restaurant: 'Restaurant',
  salon: 'Salon & Spa',
  hotel: 'Hotel',
  retail: 'Retail shop',
  clinic: 'Clinic',
  gym: 'Gym & Fitness',
  other: 'Other local business',
};

export const openingHoursSchema = z
  .array(
    z.object({
      day: z.number().int().min(0).max(6),
      closed: z.boolean().optional().default(false),
      open: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour times like 09:30.'),
      close: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour times like 21:00.'),
    }),
  )
  .max(7)
  .optional()
  .nullable();

export const businessInputSchema = z.object({
  name: z.string().trim().min(2, 'Enter the business name.').max(120),
  category: z.enum(CATEGORIES),
  description: z.string().trim().max(1200).optional().default(''),
  logoUrl: z.string().trim().max(500_000).optional().nullable(),
  address: z.string().trim().max(400).optional().nullable(),
  phone: z.string().trim().max(20).optional().nullable(),
  websiteUrl: externalUrl.optional().nullable(),
  instagramUrl: externalUrl.optional().nullable(),
  facebookUrl: externalUrl.optional().nullable(),
  youtubeUrl: externalUrl.optional().nullable(),
  whatsappNumber: z.string().trim().max(20).optional().nullable(),
  googleReviewUrl: googleReviewUrl.optional().nullable(),
  menuUrl: externalUrl.optional().nullable(),
  coverImageUrl: z.string().trim().max(500_000).optional().nullable(),
  mapsUrl: externalUrl.optional().nullable(),
  openingHours: openingHoursSchema,
  // The owner's own accent. Null means "derive it from the cover photograph".
  themeAccent: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, 'Pick a colour like #4A2545.').optional().nullable(),
  // The world the page is built in. Null means "the one your category starts on".
  themeWorld: z.enum(['cafe', 'salon', 'gym']).optional().nullable(),
  // Facts about the shop itself, shown in the stats row when the owner has filled them in.
  dishCount: z.number().int().min(1).max(999).optional().nullable(),
  foundedYear: z.number().int().min(1800).max(2100).optional().nullable(),
});

export const destinationKinds = [
  'google_review',
  'instagram',
  'whatsapp',
  'website',
  'facebook',
  'youtube',
  'menu',
  'phone',
  'directions',
] as const;

export const destinationSchema = z.object({
  kind: z.enum(destinationKinds),
  label: z.string().trim().min(1).max(60),
  url: z.string().trim().min(1).max(2048),
  position: z.number().int().min(0).max(99).optional().default(0),
  enabled: z.boolean().optional().default(true),
});

export const emailSchema = z.string().trim().toLowerCase().email('Enter a valid email address.').max(254);

export const registerSchema = z.object({
  email: emailSchema,
  password: z.string().min(10, 'Use at least 10 characters.').max(200),
  fullName: z.string().trim().min(2, 'Enter your name.').max(120),
  phone: z.string().trim().max(20).optional().nullable(),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password.').max(200),
});

export const cardOrderSchema = z.object({
  recipientName: z.string().trim().min(2, 'Enter the recipient name.').max(120),
  phone: phoneNumber,
  addressLine1: z.string().trim().min(4, 'Enter the street address.').max(200),
  addressLine2: z.string().trim().max(200).optional().nullable(),
  city: z.string().trim().min(2, 'Enter the city.').max(80),
  state: z.string().trim().min(2, 'Enter the state.').max(80),
  pincode: z
    .string()
    .trim()
    .regex(/^\d{5,6}$/, 'Enter a valid PIN code.'),
  notes: z.string().trim().max(500).optional().nullable(),
});

export const upiReferenceSchema = z
  .string()
  .trim()
  .min(6, 'Enter the UPI reference (UTR) from your payment app.')
  .max(40)
  .regex(/^[A-Za-z0-9]+$/, 'The UPI reference is letters and numbers only.');
