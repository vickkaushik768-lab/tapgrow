import React, { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../../lib/api';
import { Button, Spinner } from '../../components/ui';

interface Landing {
  business: {
    id: string; name: string; slug: string; category: string; categoryLabel: string;
    description: string; logoUrl?: string | null; address?: string | null; phone?: string | null; isDemo: boolean;
  };
  page: { headline?: string | null; subheadline?: string | null } | null;
  destinations: { id: string; kind: string; label: string; url: string }[];
  sampleAnalytics?: { note: string; scans14d: number };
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

export default function BusinessPage({ demo = false }: { demo?: boolean }) {
  const { slug } = useParams();
  const [params] = useSearchParams();
  const scanId = params.get('s');
  const [data, setData] = useState<Landing | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const path = demo ? '/api/public/demo' : `/api/public/b/${slug}`;
    api
      .get<Landing>(path)
      .then(setData)
      .catch((err) => setError(err instanceof ApiError ? err.message : 'This page is not available.'));
  }, [demo, slug]);

  async function open(destination: { id: string; kind: string; url: string }) {
    try {
      await api.post('/api/public/events', { slug: data?.business.slug, destinationId: destination.id, kind: destination.kind, scanId });
    } catch {
      /* a failed count must never block the customer */
    }
    window.open(destination.url, '_blank', 'noopener,noreferrer');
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

  return (
    <div className="min-h-screen bg-cream">
      {data.business.isDemo ? (
        <div className="bg-champagne/15 px-4 py-2.5 text-center text-xs text-[#6d5423]">
          Sample TapGrow page · sample data ·{' '}
          <Link to="/register" className="font-medium underline">create yours</Link>
        </div>
      ) : null}
      <div className="mx-auto w-full max-w-[520px] pb-14">
        <div className="bg-ink px-6 pb-10 pt-12 text-center">
          {data.business.logoUrl ? (
            <img src={data.business.logoUrl} alt={`${data.business.name} logo`} className="mx-auto h-20 w-20 rounded-2xl border border-champagne/25 object-cover" />
          ) : (
            <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-2xl border border-champagne/30 bg-charcoal font-display text-2xl text-champagne">{initials}</div>
          )}
          <h1 className="mt-5 font-display text-[2rem] leading-tight text-cream">{data.business.name}</h1>
          <p className="mt-1.5 text-[0.62rem] uppercase tracking-brand text-champagne/80">{data.business.categoryLabel}</p>
          {data.business.description ? (
            <p className="mx-auto mt-4 max-w-sm text-sm leading-relaxed text-cream/55">{data.business.description}</p>
          ) : null}
          {data.business.address ? <p className="mt-4 text-xs text-cream/40">{data.business.address}</p> : null}
        </div>

        <div className="space-y-2.5 px-4 pt-6">
          {data.destinations.map((d) => (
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
          {data.destinations.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-hairline px-5 py-8 text-center text-sm text-muted">This business has not added any links yet.</p>
          ) : null}
        </div>

        <div className="mt-10 text-center">
          <p className="text-[0.65rem] uppercase tracking-[0.18em] text-muted">Powered by</p>
          <Link to="/" className="mt-2 inline-block font-display text-lg tracking-[0.14em] text-ink/70">TAPGROW</Link>
          <p className="mt-1 text-[0.65rem] text-muted">Scan. Connect. Grow.</p>
        </div>
      </div>
    </div>
  );
}
