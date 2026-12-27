import React, { useState } from 'react';
import { Badge, Button, Card, CardHeader, Skeleton, useToast } from '../../components/ui';
import { useBusiness } from '../../components/Layout';
import { useApiData } from '../../lib/auth';
import { api, ApiError } from '../../lib/api';

export default function ReferralsPage() {
  const { current } = useBusiness();
  const { data, loading, reload } = useApiData<any>(
    current ? `/api/businesses/${current.id}/referrals` : null,
    [current?.id],
  );
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  if (!current) return null;

  const link = data?.link ? `${window.location.origin}${data.link}` : '';

  async function applyCredit() {
    setBusy(true);
    try {
      const res = await api.post<any>(`/api/businesses/${current!.id}/referrals/apply-credit`);
      toast.push(`Added ${res.monthsAdded} month to your subscription.`, 'success');
      reload();
    } catch (err) {
      toast.push(err instanceof ApiError ? err.message : 'Could not apply the credit.', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="eyebrow">Referrals</p>
        <h1 className="mt-1 font-display text-3xl">Bring a business, earn a month</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          When a business you refer pays for its first month, you get one month free. Rewards are account credit only. This has nothing
          to do with Google reviews: reviews are never part of the reward, and no reward depends on a review.
        </p>
      </div>

      <Card>
        <CardHeader title="Your code" subtitle="Share this link with another business owner." />
        {loading ? <Skeleton className="h-24" /> : (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <span className="rounded-xl border border-hairline bg-sand/50 px-4 py-2 font-mono text-lg tracking-wide">{data?.code}</span>
              <Button type="button" variant="secondary" size="sm" onClick={() => { navigator.clipboard?.writeText(link); toast.push('Link copied.', 'success'); }}>
                Copy link
              </Button>
              <span className="text-xs text-muted">{link}</span>
            </div>
            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-hairline p-4">
                <p className="text-xs uppercase tracking-wide text-muted">Invited</p>
                <p className="mt-1 text-2xl">{data?.invited?.length ?? 0}</p>
              </div>
              <div className="rounded-xl border border-hairline p-4">
                <p className="text-xs uppercase tracking-wide text-muted">Months earned</p>
                <p className="mt-1 text-2xl">{data?.monthsEarned ?? 0}</p>
              </div>
              <div className="rounded-xl border border-hairline p-4">
                <p className="text-xs uppercase tracking-wide text-muted">Credit ready</p>
                <p className="mt-1 text-2xl">{data?.creditsAvailable ?? 0}</p>
              </div>
            </div>
            {data?.creditsAvailable ? (
              <div className="mt-4">
                <Button type="button" size="sm" loading={busy} onClick={applyCredit}>Apply one month to my subscription</Button>
              </div>
            ) : null}
          </>
        )}
      </Card>

      <Card>
        <CardHeader title="Businesses you invited" subtitle="A reward is created when their first payment is verified." />
        {loading ? <Skeleton className="h-20" /> : data?.invited?.length ? (
          <div className="space-y-2">
            {data.invited.map((r: any, i: number) => (
              <div key={i} className="flex items-center justify-between rounded-lg border border-hairline px-4 py-3 text-sm">
                <span>{r.referredBusinessId ? 'A business you referred' : 'Signed up with your code'}</span>
                <Badge tone={r.status === 'rewarded' ? 'success' : 'neutral'}>{r.status === 'rewarded' ? 'Paid - reward earned' : 'Signed up'}</Badge>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted">Nobody has used your code yet.</p>
        )}
      </Card>
    </div>
  );
}
