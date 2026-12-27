import React from 'react';
import { Link } from 'react-router-dom';
import { Alert, Badge, Card, Skeleton, Stat } from '../../components/ui';
import { useApiData } from '../../lib/auth';
import { formatPaise } from '../../lib/api';
import { AdminPanel } from './shared';

export default function AdminOverview() {
  const { data, loading } = useApiData<any>('/api/admin/stats');
  const integrations = useApiData<any>('/api/admin/integrations');

  return (
    <AdminPanel title="Platform overview" subtitle="Everything counted from the live database.">
      {loading || !data ? <Skeleton className="h-40" /> : (
        <div className="space-y-6">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Users" value={data.users} />
            <Stat label="Businesses" value={data.businesses} hint={`${data.demoBusinesses} demo`} />
            <Stat label="Active subscriptions" value={data.activeSubscriptions} hint={`${data.trialing} on trial`} />
            <Stat label="MRR" value={formatPaise(data.mrrPaise)} tone="gold" hint="Active × ₹999" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Payments to verify" value={data.pendingPayments} hint={`${data.verifiedPayments} verified`} />
            <Stat label="Collected" value={formatPaise(data.collectedPaise)} hint="Verified payments" />
            <Stat label="Scans" value={data.scans} hint={`${data.clicks} clicks`} />
            <Stat label="Card orders" value={data.cardOrders} hint={`${data.openTickets} open tickets`} />
          </div>
          <div className="flex flex-wrap gap-3">
            <Link to="/admin/payments?status=submitted" className="text-sm underline">Verify payments →</Link>
            <Link to="/admin/orders" className="text-sm underline">Card orders →</Link>
            <Link to="/admin/tickets" className="text-sm underline">Support →</Link>
          </div>
        </div>
      )}

      <div className="mt-8">
        <h2 className="font-display text-xl">Integrations</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {integrations.data
            ? Object.entries(integrations.data.integrations as Record<string, any>).map(([key, value]) => (
                <Card key={key} className="p-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-medium capitalize">{key}</p>
                    <Badge tone={value.configured ? 'active' : 'rejected'}>{value.configured ? 'configured' : 'blocked'}</Badge>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-muted">{value.note}</p>
                  {value.missing?.length ? <p className="mt-2 text-xs text-danger">Missing: {value.missing.join(', ')}</p> : null}
                </Card>
              ))
            : <Skeleton className="h-24" />}
        </div>
      </div>

      <div className="mt-8">
        <Alert tone="info" title="UPI is the payment rail">
          Payments are collected by UPI to the VPA in Settings. A business submits its UPI reference and an administrator verifies it before the month opens. Razorpay is a documented stub, not an implemented integration.
        </Alert>
      </div>
    </AdminPanel>
  );
}
