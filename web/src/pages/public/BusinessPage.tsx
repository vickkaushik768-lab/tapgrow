import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../../lib/api';
import { Button, Spinner, useToast } from '../../components/ui';
import { CaptureCard } from '../../components/CaptureCard';
import { useAccent } from '../../lib/accent';
import { worldFor, wordsFor } from '../../lib/worlds';
import { groupHours, statusAt, type DayHours } from '../../lib/hours';
import './publicPage.css';

interface Landing {
  business: {
    id: string; name: string; slug: string; category: string; categoryLabel: string;
    description: string; logoUrl?: string | null; address?: string | null; phone?: string | null; isDemo: boolean;
    themeAccent?: string | null;
    themeWorld?: string | null;
    dishCount?: number | null;
    foundedYear?: number | null;
  };
  page: { headline?: string | null; subheadline?: string | null } | null;
  destinations: { id: string; kind: string; label: string; url: string }[];
  coverImageUrl?: string | null;
  mapsUrl?: string | null;
  openingHours?: DayHours[] | null;
  feedbackEnabled?: boolean;
  captureOffer?: { percent: number; headline: string; note: string } | null;
  menuImages?: { id: string; url: string; width: number | null; height: number | null }[];
}

/** One set of strokes, so the three worlds share the same drawings at the same weight. */
const GLYPH: Record<string, React.ReactNode> = {
  google_review: <path d="M12 3.6l2.5 5.1 5.6.8-4 3.9 1 5.5-5.1-2.7-5.1 2.7 1-5.5-4-3.9 5.6-.8z" />,
  instagram: <><rect x="3.5" y="3.5" width="17" height="17" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17" cy="7" r="1" /></>,
  whatsapp: <><path d="M20 12a8 8 0 1 1-3.2-6.4" /><path d="M4 20l1.6-4.2A8 8 0 0 1 20 12" /><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5" /></>,
  website: <><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.5 2.4 3.8 5.3 3.8 8.5s-1.3 6.1-3.8 8.5c-2.5-2.4-3.8-5.3-3.8-8.5S9.5 5.9 12 3.5z" /></>,
  facebook: <path d="M14.5 8.5h2.5V5h-2.5a4 4 0 0 0-4 4v2H8v3.5h2.5V21H14v-6.5h2.5L17 11h-3V9.5a1 1 0 0 1 1-1z" />,
  youtube: <><rect x="2.5" y="6" width="19" height="12" rx="3.5" /><path d="M10.5 9.5l5 2.5-5 2.5z" /></>,
  menu: <><path d="M6 4.5h9.5A2.5 2.5 0 0 1 18 7v13l-6-3-6 3V6.5A2 2 0 0 1 6 4.5z" /><path d="M9 8.5h5" /></>,
  phone: <path d="M6.5 4h2.7l1.6 4-2 1.4a10 10 0 0 0 5.8 5.8l1.4-2 4 1.6v2.7A2.5 2.5 0 0 1 17.5 20C10.6 19.6 4.4 13.4 4 6.5A2.5 2.5 0 0 1 6.5 4z" />,
  pin: <><path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z" /><circle cx="12" cy="10" r="2.6" /></>,
  zoom: <><circle cx="11" cy="11" r="6.5" /><path d="M11 8.5v5M8.5 11h5M16 16l4 4" /></>,
  share: <><circle cx="6" cy="12" r="2.4" /><circle cx="17.5" cy="6.5" r="2.4" /><circle cx="17.5" cy="17.5" r="2.4" /><path d="M8.2 10.9l7.1-3.3M8.2 13.1l7.1 3.3" /></>,
  message: <><path d="M20 12a7.5 7.5 0 0 1-7.5 7.5H5l1.6-3.4A7.5 7.5 0 1 1 20 12z" /></>,
  arrow: <><path d="M7 17L17 7" /><path d="M9 7h8v8" /></>,
  chevron: <path d="M6 9l6 6 6-6" />,
};

function Glyph({ name }: { name: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      {GLYPH[name] ?? GLYPH.website}
    </svg>
  );
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * The photographs a page opens on when the owner has not given one, by world. A set per world rather
 * than one picture, because one picture per kind makes every shop of that kind look like the same
 * shop. Same licence note as every other image: see web/public/worlds/CREDITS.md.
 */
const WORLD_PHOTOS: Record<string, string[]> = {
  cafe: ['/worlds/cafe-1.jpg', '/worlds/cafe-2.jpg', '/worlds/cafe-3.jpg', '/worlds/cafe-4.jpg', '/worlds/cafe-5.jpg', '/worlds/cafe-6.jpg'],
  restaurant: ['/worlds/restaurant-1.jpg', '/worlds/restaurant-2.jpg', '/worlds/restaurant-3.jpg', '/worlds/restaurant-4.jpg', '/worlds/restaurant-5.jpg', '/worlds/restaurant-6.jpg'],
  salon: ['/worlds/salon-1.jpg', '/worlds/salon-2.jpg', '/worlds/salon-3.jpg', '/worlds/salon-4.jpg', '/worlds/salon-5.jpg', '/worlds/salon-6.jpg'],
  gym: ['/worlds/gym-1.jpg', '/worlds/gym-2.jpg', '/worlds/gym-3.jpg', '/worlds/gym-4.jpg', '/worlds/gym-5.jpg', '/worlds/gym-6.jpg'],
  common: ['/worlds/common-1.jpg', '/worlds/common-2.jpg', '/worlds/common-3.jpg', '/worlds/common-4.jpg', '/worlds/common-5.jpg', '/worlds/common-6.jpg'],
};

/**
 * Which photograph of the world a given business opens on. A hash of the business's own id, so the
 * page is stable: the same shop shows the same room on every visit, on every device, and after every
 * deploy. FNV-1a because it is a few lines, needs no dependency, and spreads three or four slots.
 */
function photoFor(world: string, businessId: string, slug: string): string {
  const set = WORLD_PHOTOS[world] || WORLD_PHOTOS.common;
  const key = businessId || slug;
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return set[hash % set.length];
}
/** Monday first, the way an Indian shopkeeper writes it. */
const DISPLAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

const QUICK_KINDS = ['google_review', 'whatsapp', 'phone'];
/**
 * The sample page shows the shape of a real page's button row without sending anyone anywhere.
 * Its own destinations are gone (they pointed at a dead review page, an unregistered Instagram and
 * somebody else's phone), so these are drawn as inert chips and labelled as samples: the prospect
 * sees what their page will carry, and no tap leaves the page.
 */
const SAMPLE_ACTIONS = [
  { kind: 'google_review', label: 'Leave a review' },
  { kind: 'instagram', label: 'Instagram' },
  { kind: 'whatsapp', label: 'WhatsApp' },
  { kind: 'website', label: 'Website' },
];
const QUICK_LABEL: Record<string, string> = {
  google_review: 'Leave a review',
  whatsapp: 'WhatsApp',
  phone: 'Call the shop',
};

/**
 * A call button on a desktop does nothing: there is no dialler behind tel:, so the tap is silently
 * swallowed. Print the number in the button itself, so a reader on a laptop can dial it or copy it,
 * and a reader on a phone still sees one tap. The number is the business's own public number.
 */
function dialLabel(url: string): string {
  const raw = url.replace(/^tel:/i, '').trim();
  const digits = raw.replace(/[^\d+]/g, '').replace(/^\+/, '');
  if (digits.length === 12 && digits.startsWith('91')) return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  if (digits.length === 10) return `${digits.slice(0, 5)} ${digits.slice(5)}`;
  return raw || 'Call the shop';
}

/**
 * The clock and the countdown, in their own component so the page around them does not re-render
 * once a second. The first render already knows the time, so nothing appears late or corrects itself.
 */
/**
 * A caption that stops mid-sentence reads as broken rather than brief. Keep whole sentences up to
 * the budget, and always keep at least the first one.
 */
function captionFor(text: string, budget: number): string {
  const sentences = text.match(/[^.!?]+[.!?]+["')\]]?\s*/g);
  if (!sentences) return text.trim();
  let out = '';
  for (const sentence of sentences) {
    if (out && out.length + sentence.length > budget) break;
    out += sentence;
  }
  return (out || sentences[0]).trim();
}

function StatusBoard({ hours }: { hours: DayHours[] | null | undefined }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const status = statusAt(hours, now);
  if (!status) return null;
  return (
    <section className="pp-status" aria-label="Open status">
      <div className="pp-status__row">
        <span className="pp-status__state">
          <span className={`pp-dot${status.open ? ' pp-dot--open' : ''}`} aria-hidden="true" />
          <span className={`pp-status__word${status.open ? ' pp-status__word--open' : ''}`}>{status.word}</span>
        </span>
        <span className="pp-clock">{status.clock}</span>
      </div>
      <p className="pp-status__next">
        {status.next}
        {status.remaining ? <> <em>· in {status.remaining}</em></> : null}
      </p>
      <div className={`pp-bar${status.open ? '' : ' pp-bar--shut'}`}>
        <i style={{ width: `${Math.round(status.progress * 100)}%` }} />
      </div>
      <div className="pp-status__times">
        <span>{status.todayOpen || '—'}</span>
        <span>{status.todayClose || '—'}</span>
      </div>
    </section>
  );
}

/**
 * Every outside link on this page (Maps, review, WhatsApp, Instagram, call) has to leave the app.
 * In the Android shell that depends on the shell handing the request to Android, and an app build
 * older than that handler turns the tap into nothing at all. Navigating the same window to a
 * foreign origin is the one route Capacitor always sends to the system, so use it inside the shell
 * and a normal new tab everywhere else.
 */
function isNativeShell(): boolean {
  const capacitor = (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return Boolean(capacitor?.isNativePlatform?.());
}

export function openExternally(url: string) {
  if (isNativeShell()) {
    window.location.href = url;
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export default function BusinessPage({ demo = false }: { demo?: boolean }) {
  const { slug } = useParams();
  const [params] = useSearchParams();
  const scanId = params.get('s');
  const [data, setData] = useState<Landing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showHours, setShowHours] = useState(false);
  const [heroFailed, setHeroFailed] = useState(false);
  const [menuAt, setMenuAt] = useState<number | null>(null);
  const viewerRef = React.useRef<HTMLDivElement | null>(null);
  const closeRef = React.useRef<HTMLButtonElement | null>(null);
  const restoreFocusRef = React.useRef<HTMLElement | null>(null);
  const swipeRef = React.useRef<{ x: number; y: number } | null>(null);
  // Pinch and pan. A menu photographed at an angle has small type, and leaning in is the whole point
  // of opening it full size. A pinch must never be read as a swipe: two fingers means zoom, one means
  // turn the page.
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const pointers = React.useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = React.useRef<{ distance: number; zoom: number } | null>(null);
  const panRef = React.useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const [showFeedback, setShowFeedback] = useState(false);
  const feedbackRef = React.useRef<HTMLElement | null>(null);
  const [feedback, setFeedback] = useState({ name: '', phone: '', rating: 0, message: '' });
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const [feedbackDone, setFeedbackDone] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  // The stats row follows the clock, but slowly: a minute is enough and a second would be a re-render
  // of the whole page every second on the cheapest phone we care about.
  const [, setMinuteTick] = useState(0);
  const toast = useToast();

  useEffect(() => {
    api
      .get<Landing>(demo ? '/api/public/demo' : `/api/public/b/${slug}`)
      .then(setData)
      .catch((err) => setError(err instanceof ApiError ? err.message : 'This page is not available.'));
  }, [demo, slug]);

  useEffect(() => {
    const id = window.setInterval(() => setMinuteTick((n) => n + 1), 60_000);
    return () => window.clearInterval(id);
  }, []);


  // Read here as well as below, because the viewer's effects need the count before the early return.
  const menuCount = data?.menuImages?.length ?? 0;
  // The accent comes from the business's own photograph, and from the world until then.
  const accent = useAccent(data?.coverImageUrl, data?.business.category, data?.business.themeAccent ?? null);
  // A chosen world wins; an unknown or corrupt value falls back to the category's world, and a
  // business with neither still lands somewhere sensible.
  const chosen = data?.business.themeWorld;
  const world = chosen && (chosen === 'cafe' || chosen === 'salon' || chosen === 'gym' || chosen === 'restaurant' || chosen === 'common')
    ? chosen
    : worldFor(data?.business.category);
  const words = wordsFor(world);
  // A restaurant's hours are part of the decision, so they start open rather than behind a chevron.
  // Nothing else changes them: once the reader closes them, they stay closed.
  useEffect(() => {
    if (data && world === 'restaurant') setShowHours(true);
  }, [data, world]);

  // While a menu photo fills the screen, the page behind it must not scroll, the keyboard must not
  // walk out of the viewer, and closing it must put the reader back on the thumbnail they opened.
  const viewerOpen = menuAt !== null;
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [menuAt]);

  useEffect(() => {
    if (!viewerOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    restoreFocusRef.current = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();

    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMenuAt(null);
        return;
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        setMenuAt((at) => (at === null ? null : Math.min(menuCount - 1, at + 1)));
        return;
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setMenuAt((at) => (at === null ? null : Math.max(0, at - 1)));
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = Array.from(
        viewerRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])') || [],
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKey);
      restoreFocusRef.current?.focus?.();
    };
    // The count is read inside the handler, so a changed set re-binds the keys.
  }, [viewerOpen, menuCount]);

  /**
   * Counting a tap must never stand between the customer and the link.
   *
   * The old version awaited the counter and then opened the URL with window.open, which is a popup
   * requested after an async call: mobile browsers block those, and a WebView without a new-window
   * handler drops them without a word. The anchor navigates itself now and the count goes out
   * beside it, unawaited.
   */
  function countClick(destination: { id: string; kind: string; url: string }) {
    const body = JSON.stringify({
      slug: data?.business.slug, destinationId: destination.id, kind: destination.kind, scanId,
    });
    try {
      if (navigator.sendBeacon) {
        navigator.sendBeacon('/api/public/events', new Blob([body], { type: 'application/json' }));
        return;
      }
      void fetch('/api/public/events', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true,
      }).catch(() => {});
    } catch {
      /* a failed count must never block the customer */
    }
  }

  /**
   * On a phone the panel opens below the button that opened it, out of sight, so the tap looks like
   * it did nothing. Opening it scrolls it into view; closing it leaves the reader where they are.
   */
  function toggleFeedback() {
    setShowFeedback((open) => {
      const next = !open;
      if (next) {
        window.setTimeout(() => {
          feedbackRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          feedbackRef.current?.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
        }, 60);
      }
      return next;
    });
  }

  async function share() {
    const url = window.location.origin + `/b/${data?.business.slug}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: data?.business.name, text: `${data?.business.name} on TapGrow`, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      toast.push('Link copied.', 'success');
    } catch {
      toast.push('Could not share on this browser.', 'error');
    }
  }

  async function submitFeedback(e: React.FormEvent) {
    e.preventDefault();
    setFeedbackBusy(true);
    setFeedbackError(null);
    try {
      await api.post('/api/public/feedback', {
        slug: data?.business.slug,
        name: feedback.name || null,
        phone: feedback.phone || null,
        rating: feedback.rating || null,
        message: feedback.message,
      });
      setFeedbackDone(true);
      setFeedback({ name: '', phone: '', rating: 0, message: '' });
    } catch (err) {
      setFeedbackError(err instanceof ApiError ? err.message : 'Could not send that. Try again.');
    } finally {
      setFeedbackBusy(false);
    }
  }

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-cream px-5">
        <div className="max-w-sm text-center">
          <p className="font-display text-3xl">Page not available</p>
          <p className="mt-3 text-sm text-muted">{error}</p>
          <Link to="/" className="mt-6 inline-block"><Button variant="secondary">Go to TapGrow</Button></Link>
        </div>
      </div>
    );
  }

  if (!data) {
    return <div className="flex min-h-screen items-center justify-center bg-cream"><Spinner className="h-6 w-6 text-champagne" /></div>;
  }

  const initials = data.business.name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  // A gym's two actions are the two that turn into a member; the review lives in ELSEWHERE.
  const quickKinds = world === 'gym' ? ['whatsapp', 'phone'] : QUICK_KINDS;
  const quick = data.destinations.filter((d) => quickKinds.includes(d.kind));
  const menuImages = data.menuImages || [];
  // A photographed menu replaces the menu link; the link stays for businesses without photos.
  const rest = data.destinations.filter(
    (d) => !quickKinds.includes(d.kind) && !(d.kind === 'menu' && menuImages.length > 0),
  );
  const address = (data.business.address || '').trim();
  const street = address ? address.split(',')[0].trim() : '';
  const locality = address ? address.split(',').slice(1).join(',').trim() : '';
  const status = statusAt(data.openingHours, new Date());
  // Only facts the page actually has: how many menu pages, when it opens, when it closes.
  // The shop's own facts when the owner has given them, and only then the ones we know anyway.
  const dishes = data.business.dishCount ?? null;
  const founded = data.business.foundedYear ?? null;
  // The page shows the sentence the server built, so the owner's preview, this page and the consent
  // record can never disagree. The world's own words are only the fallback.
  const offerTail = data.captureOffer
    ? data.captureOffer.headline.replace(new RegExp(`^\\s*${data.captureOffer.percent}\\s*%\\s*`), '') || words.offer
    : words.offer;
  const stats = [
    dishes ? { value: String(dishes), label: dishes === 1 ? words.itemsOne : words.items }
      : menuImages.length > 0 ? { value: String(menuImages.length), label: menuImages.length === 1 ? words.pagesOne : words.pages } : null,
    status
      ? status.open && status.todayClose
        ? { value: status.todayClose.replace(':00', ''), label: 'closes today' }
        : status.nextAt
          ? { value: status.nextAt.replace(':00', ''), label: status.nextWhen === 'today' ? 'opens today' : `opens ${status.nextWhen}` }
          : null
      : null,
    // Only while open: once the shop is shut, "closes today" names a time that has already passed.
    founded ? { value: String(founded), label: words.founded }
      : status?.open && status.todayClose ? { value: status.todayClose.replace(':00', ''), label: 'closes today' } : null,
  ].filter(Boolean).filter((stat, index, all) => all.findIndex((other) => other!.value === stat!.value && other!.label === stat!.label) === index) as { value: string; label: string }[];

  // The owner's own photograph first. Without one, the room this kind of business is, so a shop that
  // has never uploaded a picture opens on somewhere rather than on a coloured rectangle; and if even
  // that cannot load, the typographic plate, which is designed rather than empty.
  const categoryPhoto = photoFor(world, data.business.id, data.business.slug);
  const heroSrc = data.coverImageUrl || categoryPhoto;
  const heroIsOwn = Boolean(data.coverImageUrl);

  function step(direction: -1 | 1) {
    setMenuAt((at) => (at === null ? null : Math.min(menuImages.length - 1, Math.max(0, at + direction))));
  }

  return (
    <div
      className={`pp pp--${world}${heroSrc && !heroFailed ? '' : ' pp--nophoto'}`}
      style={{
        '--pp-accent': accent.accent,
        '--pp-accent-soft': accent.soft,
        '--pp-accent-ink': accent.ink,
      } as React.CSSProperties}
    >
      {data.business.isDemo ? (
        <div className="pp-demo">
          Sample TapGrow page · sample data · <Link to="/register">create yours</Link>
        </div>
      ) : null}

      <div className="pp-shell">
        {/* The business's own photograph, then a photograph of the kind of room it is, then a plate in
            its accent if even that cannot load. */}
        <header className={`pp-hero${heroSrc && !heroFailed ? '' : ' pp-hero--plate'}`}>
          {heroSrc && !heroFailed ? (
            <>
              <img
                src={heroSrc}
                alt=""
                fetchPriority="high"
                decoding="async"
                width={1400}
                height={880}
                onError={() => setHeroFailed(true)}
              />
              <span className="pp-hero__fade" aria-hidden="true" />
              {heroIsOwn ? null : <span className="pp-hero__credit" aria-hidden="true" />}
            </>
          ) : (
            <div className="pp-hero__monogram" aria-hidden="true">{initials}</div>
          )}
          <span className="pp-hero__badge">{data.business.categoryLabel}</span>
          <div className="pp-hero__over">
            <h1 className="pp-name"><span className="pp-name__wrap">{data.business.name}</span></h1>
            <div className="pp-rule">
              <i aria-hidden="true" />
              <span>{data.business.categoryLabel}</span>
              <i aria-hidden="true" />
            </div>
            {/* With no photograph the address block a screen below already carries the locality,
                city, state and pin; printing them on the plate as well is the same line twice. */}
            {locality && data.coverImageUrl ? <p className="pp-city">{locality}</p> : null}
          </div>
        </header>

        <StatusBoard hours={data.openingHours} />

        <section className="pp-section pp-section--place">
          <div className="pp-label">
            <span className="pp-label__text"><i aria-hidden="true" />The place</span>
          </div>
          {data.page?.headline && data.page.headline.trim().toLowerCase() !== data.business.name.trim().toLowerCase() ? (
            <h2 className="pp-headline">{data.page.headline}</h2>
          ) : null}
          {data.business.description ? (
            <p className="pp-blurb">
              {world === 'restaurant' ? captionFor(data.business.description, 140) : data.business.description}
            </p>
          ) : null}
        </section>

        {address || quick.length > 0 ? (
          <section className="pp-section pp-section--find">
            <div className="pp-label">
              <span className="pp-label__text"><i aria-hidden="true" />Address</span>
              {data.mapsUrl ? (
                /* A plain link, same tab, no target and no window.open. Inside the Android shell a
                   new-window request is a popup the WebView can drop on the floor, and a handler that
                   cancels the tap and navigates by script can be cancelled just as silently. A real
                   navigation to another origin is the one shape Capacitor's WebViewClient always
                   hands to Android, which opens Maps or the browser. */
                <a className="pp-label__link" href={data.mapsUrl}>
                  Open in Google Maps
                  <svg viewBox="0 0 24 24" aria-hidden="true" style={{ width: 14, height: 14, stroke: 'currentColor', fill: 'none', strokeWidth: 1.8 }}>
                    {GLYPH.arrow}
                  </svg>
                </a>
              ) : null}
            </div>
            {address ? (
              <address className="pp-addr">
                <span className="pp-addr__pin"><Glyph name="pin" /></span>
                <p>
                  <b>{data.business.name}</b>
                  {address.split(',').map((part, i) => (
                    <span key={i} style={{ display: 'block' }}>{part.trim()}</span>
                  ))}
                </p>
              </address>
            ) : null}
            {quick.length > 0 ? (
              <nav className={`pp-quick${quick.length === 1 ? ' pp-quick--single' : ''}`} aria-label="Quick actions">
                {quick.map((d) => (
                  <a key={d.id} href={d.url} onClick={() => countClick(d)}>
                    <Glyph name={d.kind} />
                    {d.kind === 'phone' ? dialLabel(d.url) : QUICK_LABEL[d.kind] ?? d.label}
                  </a>
                ))}
              </nav>
            ) : data.business.isDemo ? (
              <div className="pp-quick pp-quick--sample" aria-label="Sample buttons, not live on this page">
                {SAMPLE_ACTIONS.map((s) => (
                  <span key={s.kind} className="pp-quick__sample" aria-disabled="true">
                    <Glyph name={s.kind} />
                    {s.label}
                  </span>
                ))}
                <p className="pp-quick__note">
                  Sample buttons. On your own page these open your Google review, Instagram, WhatsApp and website.
                </p>
              </div>
            ) : null}
          </section>
        ) : null}

        {stats.length > 0 ? (
          <section className="pp-section pp-section--stats">
            <div className="pp-stats" style={{ gridTemplateColumns: `repeat(${stats.length}, 1fr)` }}>
              {stats.map((stat) => (
                <div className="pp-stat" key={stat.label}>
                  <b>{stat.value}</b>
                  <span>{stat.label}</span>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {menuImages.length > 0 ? (
          <section className="pp-section pp-section--menu">
            <div className="pp-label">
              <span className="pp-label__text"><i aria-hidden="true" />{words.menu}</span>
              <span className="pp-zoom-hint"><Glyph name="zoom" />Tap to zoom</span>
            </div>
            <div
              className={`pp-thumbs${menuImages.length === 1 ? ' pp-thumbs--single' : ''}${menuImages.length > 1 ? ' pp-thumbs--pair' : ''}`}
            >
              {menuImages.map((image, index) => (
                <div className="pp-menu-item" key={image.id}>
                  <span className="pp-menu-item__tag">{words.menu} · {index + 1} / {menuImages.length}</span>
                  <button
                    type="button"
                    className="pp-thumb"
                    onClick={() => setMenuAt(index)}
                    aria-label={`Open menu photo ${index + 1} of ${menuImages.length}`}
                  >
                    <img src={image.url} alt={`Menu, page ${index + 1}`} loading="lazy" />
                    <span className="pp-thumb__zoom" aria-hidden="true"><Glyph name="zoom" /></span>
                  </button>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {!data.business.isDemo ? (
          <CaptureCard
            slug={data.business.slug}
            businessName={data.business.name}
            scanId={scanId}
            offer={data.captureOffer ?? null}
            offerLine={offerTail}
          />
        ) : null}

        {rest.length > 0 ? (
          <section className="pp-section pp-section--social">
            <div className="pp-label">
              <span className="pp-label__text"><i aria-hidden="true" />Elsewhere</span>
            </div>
            {rest.map((d) => (
              <a key={d.id} href={d.url} onClick={() => countClick(d)} className="pp-row">
                <span className="pp-row__icon"><Glyph name={d.kind} /></span>
                <span>{d.label}</span>
                <span className="pp-chev" aria-hidden="true">›</span>
              </a>
            ))}
          </section>
        ) : null}

        {data.openingHours && data.openingHours.length > 0 ? (
          <section className="pp-section pp-section--hours">
            <div className="pp-label">
              <span className="pp-label__text"><i aria-hidden="true" />Hours</span>
            </div>
            <button
              type="button"
              onClick={() => setShowHours((v) => !v)}
              className="pp-hours-toggle"
              aria-expanded={showHours}
              style={{ marginTop: 12 }}
            >
              <span>
                <b>Opening hours</b>
                <small>{status?.open ? 'Open now' : status ? status.next : 'Tap to see the week'}</small>
              </span>
              <i aria-hidden="true" style={{ transform: showHours ? 'rotate(180deg)' : undefined }}><Glyph name="chevron" /></i>
            </button>
            {showHours ? (
              <div className="pp-hours-list">
                {groupHours(data.openingHours, DISPLAY_ORDER, DAYS, new Date().getDay()).map((group) => (
                  <div key={group.label} className={`pp-hours${group.today ? ' pp-hours--today' : ''}`}>
                    <span>{group.label}</span>
                    <span>{group.text}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </section>
        ) : null}

        <section className="pp-section pp-section--pair">
          <div className="pp-pair">
            <button type="button" onClick={share}>
              <Glyph name="share" />
              Share this page
            </button>
            {data.feedbackEnabled ? (
              <button type="button" onClick={toggleFeedback} aria-expanded={showFeedback}>
                <Glyph name="message" />
                Private feedback
              </button>
            ) : null}
          </div>
        </section>

        {showFeedback ? (
          <section className="pp-section pp-section--feedback" ref={feedbackRef}>
            <div className="pp-card">
              {feedbackDone ? (
                <div style={{ textAlign: 'center' }}>
                  <p className="pp-headline" style={{ fontSize: 22 }}>Thank you.</p>
                  <p className="pp-blurb">
                    Your message goes privately to the business. It is not published and it does not affect their Google reviews.
                  </p>
                </div>
              ) : (
                <form onSubmit={submitFeedback}>
                  <p className="pp-capture__title">Private feedback</p>
                  <p className="pp-capture__sub" style={{ marginBottom: 4 }}>
                    This goes only to the business owner. It is not a Google review and is never published.
                  </p>
                  {feedbackError ? <p className="pp-field__msg">{feedbackError}</p> : null}
                  <div className="pp-two">
                    <div className="pp-field">
                      <label htmlFor="fb-name">Your name</label>
                      <input id="fb-name" value={feedback.name} onChange={(e) => setFeedback({ ...feedback, name: e.target.value })} />
                    </div>
                    <div className="pp-field">
                      <label htmlFor="fb-phone">Phone (optional)</label>
                      <input id="fb-phone" value={feedback.phone} onChange={(e) => setFeedback({ ...feedback, phone: e.target.value })} />
                    </div>
                  </div>
                  <div className="pp-field">
                    <span className="pp-label__text" style={{ display: 'block', marginBottom: 6 }}>How was it?</span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          aria-label={`${n} star`}
                          onClick={() => setFeedback({ ...feedback, rating: n === feedback.rating ? 0 : n })}
                          className={`pp-star${feedback.rating >= n ? ' pp-star--on' : ''}`}
                        >
                          ★
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="pp-field">
                    <label htmlFor="fb-message">Message</label>
                    <textarea
                      id="fb-message"
                      required
                      rows={3}
                      placeholder="What could be better?"
                      value={feedback.message}
                      onChange={(e) => setFeedback({ ...feedback, message: e.target.value })}
                    />
                  </div>
                  <button type="submit" className="pp-btn" disabled={feedbackBusy}>
                    {feedbackBusy ? <span className="pp-spinner" aria-hidden="true" /> : null}
                    Send privately
                  </button>
                </form>
              )}
            </div>
          </section>
        ) : null}

        <footer className="pp-foot">
          <Link to="/" style={{ textDecoration: 'none' }}><b>TAPGROW</b></Link>
          <span>Scan · connect · grow</span>
        </footer>

        {menuAt !== null && menuImages[menuAt] ? createPortal(
          <div
            ref={viewerRef}
            tabIndex={-1}
            className="fixed inset-0 z-50 flex flex-col bg-ink"
            role="dialog"
            aria-modal="true"
            aria-label={`Menu photo ${menuAt + 1} of ${menuImages.length}`}
          >
            <div className="flex items-center justify-between px-4 py-3 text-cream">
              <span className="text-xs tracking-wide">{menuAt + 1} / {menuImages.length}</span>
              <button ref={closeRef} type="button" onClick={() => setMenuAt(null)} aria-label="Close menu photo" className="rounded-lg border border-white/20 px-3 py-1 text-sm">
                Close
              </button>
            </div>
            {/* The page fills the frame: a menu a customer cannot read is a menu they did not see.
                A portrait page fills the width and scrolls if it is taller than the screen. */}
            <div
              className={`flex flex-1 items-start justify-center ${zoom > 1 ? 'overflow-hidden' : 'overflow-y-auto overflow-x-hidden'}`}
              style={{ touchAction: zoom > 1 ? 'none' : 'pan-y' }}
              onPointerDown={(event) => {
                pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
                if (pointers.current.size === 2) {
                  // Two fingers is a pinch, so any swipe that was starting is dropped.
                  swipeRef.current = null;
                  panRef.current = null;
                  const [a, b] = Array.from(pointers.current.values());
                  pinchRef.current = { distance: Math.hypot(a.x - b.x, a.y - b.y), zoom };
                  return;
                }
                swipeRef.current = { x: event.clientX, y: event.clientY };
                if (zoom > 1) panRef.current = { x: event.clientX, y: event.clientY, panX: pan.x, panY: pan.y };
              }}
              onPointerMove={(event) => {
                if (pointers.current.has(event.pointerId)) {
                  pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
                }
                const pinch = pinchRef.current;
                if (pinch && pointers.current.size >= 2) {
                  const [a, b] = Array.from(pointers.current.values());
                  const distance = Math.hypot(a.x - b.x, a.y - b.y);
                  const next = Math.min(4, Math.max(1, (pinch.zoom * distance) / Math.max(1, pinch.distance)));
                  setZoom(next);
                  if (next === 1) setPan({ x: 0, y: 0 });
                  return;
                }
                const panning = panRef.current;
                if (panning && zoom > 1) {
                  setPan({ x: panning.panX + (event.clientX - panning.x), y: panning.panY + (event.clientY - panning.y) });
                }
              }}
              onPointerUp={(event) => {
                pointers.current.delete(event.pointerId);
                if (pointers.current.size < 2) pinchRef.current = null;
                const panning = panRef.current;
                panRef.current = null;
                const start = swipeRef.current;
                swipeRef.current = null;
                if (zoom > 1 || panning) return;
                if (!start) return;
                const dx = event.clientX - start.x;
                const dy = event.clientY - start.y;
                // A thumb moving sideways is a page turn; a mostly vertical drag is a scroll.
                if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.2) step(dx < 0 ? 1 : -1);
              }}
              onPointerCancel={(event) => {
                pointers.current.delete(event.pointerId);
                pinchRef.current = null;
                panRef.current = null;
                swipeRef.current = null;
              }}
              onDoubleClick={() => {
                setZoom((z) => (z > 1 ? 1 : 2));
                setPan({ x: 0, y: 0 });
              }}
            >
              <img
                src={menuImages[menuAt].url}
                alt={`Menu, page ${menuAt + 1} of ${menuImages.length}`}
                draggable={false}
                className="block h-auto w-full max-w-full select-none"
                style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, transformOrigin: 'top center' }}
              />
            </div>
            {zoom > 1 ? (
              <p className="pb-1 text-center text-[0.68rem] text-cream/60">Pinch or double tap to zoom out, drag to move</p>
            ) : null}
            {menuImages.length > 1 ? (
              <p className="pb-1 text-center text-[0.68rem] text-cream/60">Swipe left or right for the next page</p>
            ) : null}
            {menuImages.length > 1 ? (
              <div className="flex items-center justify-between gap-3 px-4 pb-5 text-cream">
                <button
                  type="button"
                  onClick={() => step(-1)}
                  disabled={menuAt === 0}
                  className="rounded-lg border border-white/20 px-4 py-2 text-sm disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  onClick={() => step(1)}
                  disabled={menuAt === menuImages.length - 1}
                  className="rounded-lg border border-white/20 px-4 py-2 text-sm disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            ) : null}
          </div>,
          document.body,
        ) : null}
      </div>
    </div>
  );
}
