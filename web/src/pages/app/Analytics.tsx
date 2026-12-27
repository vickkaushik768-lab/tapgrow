import React, { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, CardHeader, EmptyState, Skeleton, Stat, Tabs } from '../../components/ui';
import { useBusiness } from '../../components/Layout';
import { useApiData } from '../../lib/auth';

type Range = '7d' | '30d' | '90d' | '12m';

interface AnalyticsData {
  totals: { scans: number; clicks: number; visitors: number; reviewClicks: number; referralScans: number };
  referrals: { visits: number; uniqueVisitors: number; signups: number; successful: number; pendingRewards: number; monthsEarned: number; conversionRate: number | null };
  series: { date: string; scans: number; clicks: number }[];
  devices: { device: string; count: number }[];
  destinations: { kind: string; label: string; clicks: number }[];
  hours: { hour: number; scans: number }[];
}

export default function AnalyticsPage() {
  const { current } = useBusiness();
  const [range, setRange] = useState<Range>('30d');
  const { data, loading } = useApiData<AnalyticsData>(current ? `/api/businesses/${current.id}/analytics?range=${range}` : null, [current?.id, range]);

  if (!current) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Analytics</p>
          <h1 className="mt-1 font-display text-3xl">What actually happened</h1>
          <p className="mt-2 text-sm text-muted">Counted from recorded scan and click events. Nothing here is estimated.</p>
        </div>
        <Tabs<Range> value={range} onChange={setRange} tabs={[{ key: '7d', label: '7 days' }, { key: '30d', label: '30 days' }, { key: '90d', label: '90 days' }, { key: '12m', label: '12 months' }]} />
      </div>

      {loading || !data ? (
        <Skeleton className="h-96 w-full" />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Stat label="Scans" value={data.totals.scans} hint={`In the last ${range}`} />
            <Stat label="Unique visitors" value={data.totals.visitors} hint="One per person per day, from a daily hash. No IP or device ID is stored." />
            <Stat label="Link clicks" value={data.totals.clicks} hint="Taps on a destination button" />
            <Stat label="Google Review clicks" value={data.totals.reviewClicks} hint="Taps on the review button" />
            <Stat label="Referral visits" value={data.referrals.visits} hint="Opens of your referral link" />
            <Stat label="Successful referrals" value={data.referrals.successful} hint={`${data.referrals.signups} signed up, ${data.referrals.successful} paid`} />
            <Stat label="Rewards earned" value={`${data.referrals.monthsEarned} mo`} hint="Credit months earned from referrals" />
            <Stat label="Pending rewards" value={`${data.referrals.pendingRewards} mo`} hint="Earned but not applied yet" />
            <Stat label="Referral conversion" value={data.referrals.conversionRate === null ? '—' : `${data.referrals.conversionRate}%`} hint="Signups per referral visit. Blank until someone visits." />
          </div>

          <Card>
            <CardHeader title="Scans and clicks" subtitle="Daily, in IST" />
            <div className="h-72 px-2 py-4">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.series} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                  <CartesianGrid stroke="#E7E1D6" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="date" tickFormatter={(v: string) => v.slice(5)} tick={{ fontSize: 10, fill: '#8C8579' }} axisLine={false} tickLine={false} minTickGap={24} />
                  <YAxis tick={{ fontSize: 11, fill: '#8C8579' }} axisLine={false} tickLine={false} allowDecimals={false} />
                  <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #E7E1D6', fontSize: 12 }} />
                  <Line type="monotone" dataKey="scans" stroke="#C8A96A" strokeWidth={2} dot={false} name="Scans" />
                  <Line type="monotone" dataKey="clicks" stroke="#0B0B0C" strokeWidth={1.5} dot={false} name="Clicks" />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader title="Destination clicks" subtitle="Which button customers actually use" />
              {data.destinations.length === 0 ? (
                <p className="px-5 py-10 text-center text-sm text-muted">No clicks recorded in this period.</p>
              ) : (
                <div className="divide-y divide-hairline/70">
                  {data.destinations.map((d) => (
                    <div key={`${d.kind}-${d.label}`} className="flex items-center justify-between px-5 py-3 text-sm">
                      <span>{d.label}</span>
                      <span className="font-medium">{d.clicks}</span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
            <Card>
              <CardHeader title="Devices" subtitle="What customers scan with" />
              {data.devices.length === 0 ? (
                <p className="px-5 py-10 text-center text-sm text-muted">No scans in this period.</p>
              ) : (
                <div className="h-56 px-2 py-4">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.devices} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                      <CartesianGrid stroke="#E7E1D6" strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="device" tick={{ fontSize: 11, fill: '#8C8579' }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: '#8C8579' }} axisLine={false} tickLine={false} allowDecimals={false} />
                      <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #E7E1D6', fontSize: 12 }} />
                      <Bar dataKey="count" fill="#C8A96A" radius={[6, 6, 0, 0]} name="Events" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>
          </div>

          <Card>
            <CardHeader title="Busy hours" subtitle="When your QR gets scanned, in IST" />
            <div className="h-52 px-2 py-4">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.hours} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                  <XAxis dataKey="hour" tickFormatter={(v: number) => `${v}h`} tick={{ fontSize: 10, fill: '#8C8579' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#8C8579' }} axisLine={false} tickLine={false} allowDecimals={false} />
                  <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #E7E1D6', fontSize: 12 }} />
                  <Bar dataKey="scans" fill="#0B0B0C" radius={[4, 4, 0, 0]} name="Scans" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>

          {data.totals.scans === 0 ? (
            <EmptyState title="No scans in this period" description="Put the card where customers already stop: the counter, the till, the door. Scans appear here within seconds." />
          ) : null}
        </>
      )}
    </div>
  );
}
