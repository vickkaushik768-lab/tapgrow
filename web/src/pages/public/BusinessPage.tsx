import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../../lib/api';
import { Button, Field, Input, Spinner, Textarea, useToast } from '../../components/ui';
import { CaptureCard } from '../../components/CaptureCard';

interface Hours { day: number; open: string; close: string; closed?: boolean }
interface Landing {
  business: {
    id: string; name: string; slug: string; category: string; categoryLabel: string;
    description: string; logoUrl?: string | null; address?: string | null; phone?: string | null; isDemo: boolean;
  };
  page: { headline?: string | null; subheadline?: string | null } | null;
  destinations: { id: string; kind: string; label: string; url: string }[];
  coverImageUrl?: string | null;
  mapsUrl?: string | null;
  openingHours?: Hours[] | null;
  feedbackEnabled?: boolean;
  captureOffer?: { percent: number; headline: string; note: string } | null;
  menuImages?: { id: string; url: string; width: number | null; height: number | null }[];
}

const KIND_ICON: Record<string, React.ReactNode> = {
  google_review: <path d="M12 3.6l2.5 5.1 5.6.8-4 3.9 1 5.5-5.1-2.7-5.1 2.7 1-5.5-4-3.9 5.6-.8z" />,
  instagram: <><rect x="3.5" y="3.5" width="17" height="17" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17" cy="7" r="1" /></>,
  whatsapp: <><path d="M20 12a8 8 0 1 1-3.2-6.4" /><path d="M4 20l1.6-4.2A8 8 0 0 1 20 12" /><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5" /></>,
  website: <><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.5 2.4 3.8 5.3 3.8 8.5s-1.3 6.1-3.8 8.5c-2.5-2.4-3.8-5.3-3.8-8.5S9.5 5.9 12 3.5z" /></>,
  facebook: <path d="M14.5 8.5h2.5V5h-2.5a4 4 0 0 0-4 4v2H8v3.5h2.5V21H14v-6.5h2.5L17 11h-3V9.5a1 1 0 0 1 1-1z" />,
  youtube: <><rect x="2.5" y="6" width="19" height="12" rx="3.5" /><path d="M10.5 9.5l5 2.5-5 2.5z" /></>,
  menu: <><path d="M6 4.5h9.5A2.5 2.5 0 0 1 18 7v13l-6-3-6 3V6.5A2 2 0 0 1 6 4.5z" /><path d="M9 8.5h5" /></>,
  phone: <path d="M6.5 4h2.7l1.6 4-2 1.4a10 10 0 0 0 5.8 5.8l1.4-2 4 1.6v2.7A2.5 2.5 0 0 1 17.5 20C10.6 19.6 4.4 13.4 4 6.5A2.5 2.5 0 0 1 6.5 4z" />,
  directions: <><path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z" /><circle cx="12" cy="10" r="2.6" /></>,
};

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function nowInIndia() {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return { dayIndex: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday')), minutes: Number(get('hour')) * 60 + Number(get('minute')) };
}

function openState(hours: Hours[] | null | undefined): { open: boolean | null; label: string } {
  if (!hours || hours.length === 0) return { open: null, label: '' };
  const { dayIndex, minutes } = nowInIndia();
  const today = hours.find((h) => h.day === dayIndex);
  if (!today) return { open: null, label: '' };
  if (today.closed) return { open: false, label: 'Closed today' };
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const open = toMin(today.open);
  const close = toMin(today.close);
  const isOpen = close > open ? minutes >= open && minutes < close : minutes >= open || minutes < close;
  return { open: isOpen, label: isOpen ? `Open now · until ${today.close}` : `Closed · opens ${today.open}` };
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

export default function BusinessPage({ demo = false }: { demo?: boolean }) {  const { slug } = useParams();
  const [params] = useSearchParams();
  const scanId = params.get('s');
  const [data, setData] = useState<Landing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showHours, setShowHours] = useState(false);
  const [menuAt, setMenuAt] = useState<number | null>(null);
  const viewerRef = React.useRef<HTMLDivElement | null>(null);
  const closeRef = React.useRef<HTMLButtonElement | null>(null);
  const restoreFocusRef = React.useRef<HTMLElement | null>(null);
  const swipeRef = React.useRef<{ x: number; y: number } | null>(null);
  const [showFeedback, setShowFeedback] = useState(false);
  const [feedback, setFeedback] = useState({ name: '', phone: '', rating: 0, message: '' });
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const [feedbackDone, setFeedbackDone] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const toast = useToast();

  useEffect(() => {
    api
      .get<Landing>(demo ? '/api/public/demo' : `/api/public/b/${slug}`)
      .then(setData)
      .catch((err) => setError(err instanceof ApiError ? err.message : 'This page is not available.'));
  }, [demo, slug]);

  const state = useMemo(() => openState(data?.openingHours), [data?.openingHours]);
  // Read here as well as below, because the viewer's effects need the count before the early return.
  const menuCount = data?.menuImages?.length ?? 0;

  // While a menu photo fills the screen, the page behind it must not scroll, the keyboard must not
  // walk out of the viewer, and closing it must put the reader back on the thumbnail they opened.
  const viewerOpen = menuAt !== null;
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

  async function open(destination: { id: string; kind: string; url: string }) {
    try {
      await api.post('/api/public/events', { slug: data?.business.slug, destinationId: destination.id, kind: destination.kind, scanId });
    } catch {
      /* a failed count must never block the customer */
    }
    openExternally(destination.url);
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
  const quick = data.destinations.filter((d) => ['google_review', 'whatsapp', 'phone'].includes(d.kind));
  const menuImages = data.menuImages || [];
  // A photographed menu replaces the menu link; the link stays for businesses without photos.
  const rest = data.destinations.filter(
    (d) => !['google_review', 'whatsapp', 'phone'].includes(d.kind) && !(d.kind === 'menu' && menuImages.length > 0),
  );

  function step(direction: -1 | 1) {
    setMenuAt((at) => (at === null ? null : Math.min(menuImages.length - 1, Math.max(0, at + direction))));
  }

  return (
    <div className="min-h-screen bg-cream">
      {data.business.isDemo ? (
        <div className="bg-champagne/15 px-4 py-2.5 text-center text-xs text-[#6d5423]">
          Sample TapGrow page · sample data · <Link to="/register" className="font-medium underline">create yours</Link>
        </div>
      ) : null}

      <div className="mx-auto w-full max-w-[560px] pb-16">
        <div className="relative">
          {data.coverImageUrl ? (
            <img src={data.coverImageUrl} alt="" className="h-44 w-full object-cover" />
          ) : (
            <div className="h-32 w-full bg-ink" />
          )}
          <div className="absolute inset-0 bg-gradient-to-b from-ink/20 via-ink/40 to-ink" />
          <div className="absolute inset-x-0 bottom-0 px-5 pb-4 text-center">
            {data.business.logoUrl ? (
              <img src={data.business.logoUrl} alt={`${data.business.name} logo`} className="mx-auto h-20 w-20 rounded-2xl border border-champagne/30 bg-ink object-cover shadow-lift" />
            ) : (
              <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-2xl border border-champagne/30 bg-charcoal font-display text-2xl text-champagne">{initials}</div>
            )}
          </div>
        </div>

        <div className="px-5 text-center">
          <h1 className="mt-4 font-display text-[2rem] leading-tight">{data.business.name}</h1>
          <p className="mt-1 text-[0.62rem] uppercase tracking-brand text-muted">{data.business.categoryLabel}</p>
          {state.open !== null ? (
            <p className={`mt-2 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[0.7rem] ${state.open ? 'border-success/25 bg-success/10 text-success' : 'border-hairline bg-white text-muted'}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${state.open ? 'bg-success' : 'bg-muted'}`} />
              {state.label}
            </p>
          ) : null}
          {data.business.description ? (
            <p className="mx-auto mt-4 max-w-sm text-sm leading-relaxed text-ink/70">{data.business.description}</p>
          ) : null}
          {data.business.address ? (
            <div className="mt-3 text-xs text-muted">
              <p>{data.business.address}</p>
              {data.mapsUrl ? (
                <a
                  href={data.mapsUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(event) => {
                    if (!isNativeShell()) return;
                    event.preventDefault();
                    openExternally(data.mapsUrl as string);
                  }}
                  className="mt-1 inline-block underline decoration-hairline underline-offset-4"
                >
                  Open in Google Maps
                </a>
              ) : null}
            </div>
          ) : null}
        </div>

        {quick.length > 0 ? (
          <div className="mt-6 grid grid-cols-3 gap-2 px-5">
            {quick.map((d) => (
              <button
                key={d.id}
                onClick={() => open(d)}
                className="flex flex-col items-center gap-2 rounded-2xl border border-hairline bg-white px-2 py-3 text-[0.72rem] font-medium shadow-soft transition hover:-translate-y-0.5 hover:border-champagne/60 hover:shadow-lift"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-ink text-champagne">
                  <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
                    {KIND_ICON[d.kind]}
                  </svg>
                </span>
                {d.kind === 'google_review' ? 'Review us' : d.kind === 'whatsapp' ? 'WhatsApp' : 'Call now'}
              </button>
            ))}
          </div>
        ) : null}

        {menuImages.length > 0 ? (
          <div className="mt-4 px-5">
            <div className="rounded-2xl border border-hairline bg-white p-4 shadow-soft">
              <div className="flex items-baseline justify-between">
                <p className="text-sm font-medium">Menu</p>
                <p className="text-[0.68rem] text-muted">{menuImages.length} photo{menuImages.length === 1 ? '' : 's'}</p>
              </div>
              <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
                {menuImages.map((image, index) => (
                  <button
                    key={image.id}
                    type="button"
                    onClick={() => setMenuAt(index)}
                    aria-label={`Open menu photo ${index + 1} of ${menuImages.length}`}
                    className="shrink-0 overflow-hidden rounded-xl border border-hairline transition hover:-translate-y-0.5 hover:shadow-lift"
                  >
                    <img src={image.url} alt={`Menu, page ${index + 1}`} loading="lazy" className="h-40 w-28 object-cover" />
                  </button>
                ))}
              </div>
              <p className="mt-2 text-[0.68rem] text-muted">Tap a photo to read it full size.</p>
            </div>
          </div>
        ) : null}

        {!data.business.isDemo ? (
          <CaptureCard
            slug={data.business.slug}
            businessName={data.business.name}
            scanId={scanId}
            offer={data.captureOffer ?? null}
          />
        ) : null}

        <div className="mt-3 space-y-2.5 px-5">
          {rest.map((d) => (
            <button
              key={d.id}
              onClick={() => open(d)}
              className="group flex w-full items-center gap-4 rounded-2xl border border-hairline bg-white px-5 py-4 text-left shadow-soft transition hover:-translate-y-0.5 hover:border-champagne/60 hover:shadow-lift"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sand text-ink/70 transition group-hover:bg-ink group-hover:text-champagne">
                <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
                  {KIND_ICON[d.kind] ?? KIND_ICON.website}
                </svg>
              </span>
              <span className="flex-1 text-[0.95rem] font-medium">{d.label}</span>
              <span className="text-muted">›</span>
            </button>
          ))}
        </div>

        {data.openingHours && data.openingHours.length > 0 ? (
          <div className="mt-4 px-5">
            <button onClick={() => setShowHours((v) => !v)} className="flex w-full items-center justify-between rounded-2xl border border-hairline bg-white px-5 py-3.5 text-sm shadow-soft">
              <span className="font-medium">Opening hours</span>
              <span className="text-muted">{showHours ? '−' : '+'}</span>
            </button>
            {showHours ? (
              <div className="mt-2 animate-fade rounded-2xl border border-hairline bg-white px-5 py-3 text-sm">
                {DAYS.map((label, i) => {
                  const h = data.openingHours!.find((x) => x.day === i);
                  return (
                    <div key={label} className="flex items-center justify-between border-b border-hairline/60 py-1.5 last:border-0">
                      <span className="text-muted">{label}</span>
                      <span>{!h || h.closed ? 'Closed' : `${h.open} – ${h.close}`}</span>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="mt-4 space-y-2.5 px-5">
          <button onClick={share} className="flex w-full items-center justify-center gap-2 rounded-2xl border border-ink/15 bg-white px-5 py-3 text-sm font-medium shadow-soft transition hover:bg-sand/60">
            Share this business
          </button>
          {data.feedbackEnabled ? (
            <button onClick={() => setShowFeedback((v) => !v)} className="w-full rounded-2xl border border-hairline bg-white px-5 py-3 text-sm text-muted shadow-soft transition hover:text-ink">
              Send private feedback to the owner
            </button>
          ) : null}
        </div>

        {showFeedback ? (
          <div className="mt-3 animate-rise px-5">
            <div className="rounded-2xl border border-hairline bg-white p-5 shadow-soft">
              {feedbackDone ? (
                <div className="text-center">
                  <p className="font-display text-xl">Thank you.</p>
                  <p className="mt-1 text-sm text-muted">Your message goes privately to the business. It is not published and it does not affect their Google reviews.</p>
                </div>
              ) : (
                <form onSubmit={submitFeedback} className="space-y-3">
                  <p className="text-sm font-medium">Private feedback</p>
                  <p className="text-xs text-muted">This goes only to the business owner. It is not a Google review and is never published.</p>
                  {feedbackError ? <p className="text-xs text-danger">{feedbackError}</p> : null}
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Your name"><Input value={feedback.name} onChange={(e) => setFeedback({ ...feedback, name: e.target.value })} /></Field>
                    <Field label="Phone (optional)"><Input value={feedback.phone} onChange={(e) => setFeedback({ ...feedback, phone: e.target.value })} /></Field>
                  </div>
                  <div>
                    <p className="label">How was it?</p>
                    <div className="flex gap-1.5">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          aria-label={`${n} star`}
                          onClick={() => setFeedback({ ...feedback, rating: n === feedback.rating ? 0 : n })}
                          className={`h-9 w-9 rounded-lg border text-sm ${feedback.rating >= n ? 'border-champagne bg-champagne/20 text-[#8a6d2f]' : 'border-hairline text-muted'}`}
                        >
                          ★
                        </button>
                      ))}
                    </div>
                  </div>
                  <Field label="Message" required>
                    <Textarea aria-label="Your feedback" value={feedback.message} onChange={(e) => setFeedback({ ...feedback, message: e.target.value })} required placeholder="What could be better?" />
                  </Field>
                  <Button type="submit" loading={feedbackBusy} className="w-full">Send privately</Button>
                </form>
              )}
            </div>
          </div>
        ) : null}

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
            <div
              className="flex flex-1 items-center justify-center overflow-auto px-2 pb-2"
              style={{ touchAction: 'pan-y' }}
              onPointerDown={(event) => {
                swipeRef.current = { x: event.clientX, y: event.clientY };
              }}
              onPointerUp={(event) => {
                const start = swipeRef.current;
                swipeRef.current = null;
                if (!start) return;
                const dx = event.clientX - start.x;
                const dy = event.clientY - start.y;
                // A thumb moving sideways is a page turn; a mostly vertical drag is a scroll.
                if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.2) step(dx < 0 ? 1 : -1);
              }}
              onPointerCancel={() => {
                swipeRef.current = null;
              }}
            >
              <img
                src={menuImages[menuAt].url}
                alt={`Menu, page ${menuAt + 1} of ${menuImages.length}`}
                draggable={false}
                className="max-h-full max-w-full select-none rounded-lg object-contain"
              />
            </div>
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

        <div className="mt-10 text-center">
          <p className="text-[0.65rem] uppercase tracking-[0.18em] text-muted">Powered by</p>
          <Link to="/" className="mt-2 inline-block font-display text-lg tracking-[0.14em] text-ink/70">TAPGROW</Link>
          <p className="mt-1 text-[0.65rem] text-muted">Scan. Connect. Grow.</p>
        </div>
      </div>
    </div>
  );
}
