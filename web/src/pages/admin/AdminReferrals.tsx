import React from 'react';
import { Badge, Button, Card, CardHeader, Skeleton, useToast } from '../../components/ui';
import { useApiData } from '../../lib/auth';
import { api, ApiError, relativeTime } from '../../lib/api';
import { AdminPanel } from './shared';

const STATUS_TONE: Record<string, 'neutral' | 'warn' | 'success' | 'danger'> = {
  signed_up: 'neutral',
  verified: 'neutral',
  rewarded: 'success',
  flagged: 'danger',
  pending: 'warn',
  approved: 'success',
  rejected: 'danger',
};

export default function AdminReferrals() {
  const { data, loading, reload } = useApiData<{ referrals: any[]; rewards: any[] }>('/api/admin/referrals');
  const toast = useToast();

  async function act(path: string, body?: any) {
    try {
      await api.post(path, body ?? {});
      toast.push('Saved.', 'success');
      reload();
    } catch (err) {
      toast.push(err instanceof ApiError ? err.message : 'Could not save that.', 'error');
    }
  }

  async function toggle(businessId: string, enabled: boolean) {
    if (!businessId) {
      toast.push('That referral has no referrer business to change.', 'error');
      return;
    }
    try {
      await api.patch(`/api/admin/businesses/${businessId}/referrals`, { enabled });
      toast.push(enabled ? 'Referrals enabled.' : 'Referrals switched off.', 'success');
      reload();
    } catch (err) {
      toast.push(err instanceof ApiError ? err.message : 'Could not change that setting.', 'error');
    }
  }

  if (loading) {
    return (
      <AdminPanel title="Referrals" subtitle="Verification, rewards and fraud flags.">
        <Skeleton className="h-40" />
      </AdminPanel>
    );
  }

  return (
    <AdminPanel title="Referrals" subtitle="Verification, reward approvals, fraud flags and per-business settings.">
      <Card>
        <CardHeader title="Rewards waiting for approval" subtitle="A credit can only be applied once it is approved here." />
        {data?.rewards.length === 0 ? <p className="text-sm text-muted">No rewards yet.</p> : (
          <div className="space-y-3">
            {data?.rewards.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hairline p-4">
                <div>
                  <p className="text-sm font-medium">{c.businessName || 'Unknown business'} · {c.months} month</p>
                  <p className="text-xs text-muted">{c.reason} · {relativeTime(c.createdAt)}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={STATUS_TONE[c.status] || 'neutral'}>{c.status}</Badge>
                  {c.status === 'pending' ? (
                    <>
                      <Button type="button" size="sm" onClick={() => act(`/api/admin/rewards/${c.id}/approve`)}>Approve</Button>
                      <Button type="button" size="sm" variant="ghost" onClick={() => act(`/api/admin/rewards/${c.id}/reject`)}>Reject</Button>
                    </>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card className="mt-6">
        <CardHeader title="Referrals" subtitle="Verify a genuine referral or flag a fraudulent one." />
        {data?.referrals.length === 0 ? <p className="text-sm text-muted">No referrals yet.</p> : (
          <div className="space-y-3">
            {data?.referrals.map((r) => (
              <div key={r.id} className="rounded-xl border border-hairline p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium">{r.referrerName || 'Unknown'} to {r.referredName || 'signed up, no business yet'}</p>
                    <p className="text-xs text-muted">Code {r.code} · {relativeTime(r.createdAt)}{r.flaggedReason ? ` · flagged: ${r.flaggedReason}` : ''}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={STATUS_TONE[r.status] || 'neutral'}>{r.status}</Badge>
                    {r.status === 'signed_up' ? (
                      <>
                        <Button type="button" size="sm" onClick={() => act(`/api/admin/referrals/${r.id}/verify`)}>Verify</Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => act(`/api/admin/referrals/${r.id}/flag`, { reason: 'Flagged by admin' })}>Flag</Button>
                      </>
                    ) : null}
                    <Button type="button" size="sm" variant="ghost" onClick={() => toggle(r.referrerId, r.referrerEnabled)}>
                      {r.referrerEnabled ? 'Switch referrals off' : 'Switch referrals on'}
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </AdminPanel>
  );
}
