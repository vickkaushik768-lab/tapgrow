import React from 'react';
import { Link } from 'react-router-dom';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Badge, Button, Card, CardHeader, EmptyState, Skeleton } from '../../components/ui';
import { useBusiness } from '../../components/Layout';
import { useApiData } from '../../lib/auth';
import { formatDate, relativeTime } from '../../lib/api';

interface OverviewData {
  scans: { total: number; today: number; week: number; month: number };
  clicks: { total: number };
  topDestination: { label: string; kind: string; clicks: number } | null;
  recent: { type: string; at: string; label: string; device: string }[];
  series: { date: string; scans: number; clicks: number }[];
}

export default function Overview() {
  const { current, loading: businessLoading } = useBusiness();
  const { data, loading } = useApiData<OverviewData>(current ? `/api/businesses/${current.id}/overview` : null, [current?.id]);
  const detail = useApiData<any>(current ? `/api/businesses/${current.id}` : null, [current?.id]);

  if (businessLoading) return <Skeleton className="h-40 w-full" />;
  if (!current) {
    return (
      <EmptyState
        title="No business yet"
        description="Create your first business to generate a QR, a page and a dashboard."
        action={<Link to="/app/onboarding"><Button>Create a business</Button></Link>}
      />
    );
  }

  const ent = current.entitlement;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Overview</p>
          <h1 className="mt-1 font-display text-3xl">{current.name}</h1>
        </div>
        <div className="flex gap-2">
          <a href={`/b/${current.slug}`} target="_blank" rel="noreferrer"><Button variant="secondary" size="sm">Open public page</Button></a>
          <Link to="/app/qr"><Button size="sm">My QR</Button></Link>
        </div>
      </div>

      {loading || !data ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />)}
        </div>
      ) : (
        <>
          {/* One strip, not four cards: four stacked cards pushed the chart and the activity below
              the fold on a phone, and a shop that has not been scanned yet saw nothing but zeros. */}
          <Card className="grid grid-cols-4 divide-x divide-hairline/70 p-0">
            {[
              { label: 'Scans', value: data.scans.total, title: 'Every scan recorded by the QR' },
              { label: 'Today', value: data.scans.today, title: 'Since midnight IST' },
              { label: 'This week', value: data.scans.week, title: 'Last 7 days' },
              { label: 'Clicks', value: data.clicks.total, title: data.topDestination ? `Top: ${data.topDestination.label}` : 'No clicks yet' },
            ].map((s) => (
              <div key={s.label} className="px-2 py-3 text-center" title={s.title}>
                <p className="font-display text-2xl leading-none">{s.value}</p>
                <p className="mt-1.5 text-[10px] uppercase tracking-[0.12em] text-muted">{s.label}</p>
              </div>
            ))}
          </Card>

          <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
            <Card>
              <CardHeader title="Last 14 days" subtitle="Scans and clicks, counted from real events." action={<Link to="/app/analytics" className="text-sm text-muted hover:text-ink">Full analytics →</Link>} />
              {data.series.every((p) => !p.scans && !p.clicks) ? (
                <p className="px-5 py-12 text-center text-sm text-muted">
                  Nothing in the last 14 days. The chart starts drawing the first time somebody scans your QR.
                </p>
              ) : (
              <div className="h-64 px-2 py-4">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.series} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                    <defs>
                      <linearGradient id="scanFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#C8A96A" stopOpacity={0.35} />
                        <stop offset="100%" stopColor="#C8A96A" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="#E7E1D6" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="date" tickFormatter={(v: string) => v.slice(8)} tick={{ fontSize: 11, fill: '#8C8579' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#8C8579' }} axisLine={false} tickLine={false} allowDecimals={false} />
                    <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #E7E1D6', fontSize: 12 }} />
                    <Area type="monotone" dataKey="scans" stroke="#C8A96A" strokeWidth={2} fill="url(#scanFill)" name="Scans" />
                    <Area type="monotone" dataKey="clicks" stroke="#0B0B0C" strokeWidth={1.5} fill="none" name="Clicks" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              )}
            </Card>

            <Card>
              <CardHeader title="Recent activity" subtitle="Newest first" />
              <div className="divide-y divide-hairline/70">
                {data.recent.length === 0 ? (
                  <p className="px-5 py-8 text-center text-sm text-muted">No activity yet. Scans appear here the moment somebody scans your QR.</p>
                ) : (
                  data.recent.map((r, i) => (
                    <div key={i} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                      <div>
                        <p className="font-medium">{r.label}</p>
                        <p className="text-xs text-muted">{r.device} · {relativeTime(r.at)}</p>
                      </div>
                      <span className={`text-xs ${r.type === 'scan' ? 'text-champagne' : 'text-ink/60'}`}>{r.type}</span>
                    </div>
                  ))
                )}
              </div>
            </Card>
          </div>
        </>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="p-5">
          <p className="eyebrow">Subscription</p>
          <div className="mt-3 flex items-center gap-3">
            <Badge tone={ent.status}>{ent.status}</Badge>
          </div>
          {/* The trial is stated once on this screen: here, with the days left and the action. It used
              to be a banner at the top, a chip in the header and a line in this card, three phrasings
              of one fact. */}
          {ent.inTrial ? (
            <p className="mt-3 text-sm text-muted">
              Free trial · {ent.daysLeft} day{ent.daysLeft === 1 ? '' : 's'} left. Every feature is unlocked.
            </p>
          ) : ent.reason ? (
            <p className="mt-3 text-sm text-muted">{ent.reason}</p>
          ) : null}
          <Link to="/app/subscription" className="mt-4 inline-block"><Button variant="secondary" size="sm">Manage subscription</Button></Link>
        </Card>
        <Card className="p-5">
          <p className="eyebrow">Your QR code</p>
          <p className="mt-3 font-mono text-sm">{current.qrCode}</p>
          <p className="mt-2 text-sm text-muted">
            This is the code inside your QR, and what the printed code points at. It never changes, and anyone who scans
            it lands on your page. {current.published ? 'Your page is live.' : 'Your page is not published yet, so a scan finds nothing.'}
          </p>
          <Link to="/app/qr" className="mt-4 inline-block"><Button variant="secondary" size="sm">Open QR</Button></Link>
        </Card>
      </div>
    </div>
  );
}
