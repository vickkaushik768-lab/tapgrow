import React, { useState } from 'react';
import { Alert, Badge, Button, Card, Field, Input, Modal, Skeleton, useToast } from '../../components/ui';
import { useApiData } from '../../lib/auth';
import { api, ApiError, formatDate } from '../../lib/api';
import { AdminPanel } from './shared';

export default function AdminBusinesses() {
  const [query, setQuery] = useState('');
  const { data, loading, reload } = useApiData<{ businesses: any[] }>(`/api/admin/businesses?query=${encodeURIComponent(query)}`, [query]);
  const [payFor, setPayFor] = useState<any>(null);
  const [note, setNote] = useState('');
  const [vpa, setVpa] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  async function act(business: any, action: 'suspend' | 'reinstate') {
    try {
      await api.post(`/api/admin/businesses/${business.id}/${action}`);
      toast.push(`${business.name} ${action === 'suspend' ? 'suspended' : 'reinstated'}.`, 'success');
      reload();
    } catch (err) {
      toast.push(err instanceof ApiError ? err.message : 'Action failed.', 'error');
    }
  }

  async function markPaid(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post(`/api/admin/businesses/${payFor.id}/mark-paid`, { note, upiVpa: vpa || undefined });
      toast.push('Payment recorded and month opened.', 'success');
      setPayFor(null);
      setNote('');
      setVpa('');
      reload();
    } catch (err) {
      toast.push(err instanceof ApiError ? err.message : 'Could not record the payment.', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AdminPanel title="Businesses" subtitle="Every business, its subscription and its scans." action={<Input placeholder="Search name, slug or owner" value={query} onChange={(e) => setQuery(e.target.value)} className="w-64" />}>
      {loading ? <Skeleton className="h-40" /> : (
        <div className="overflow-x-auto">
          <table className="table-base min-w-[860px]">
            <thead><tr><th>Business</th><th>Owner</th><th>Subscription</th><th>Scans</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              {data?.businesses.map((b) => (
                <tr key={b.id}>
                  <td>
                    <p className="font-medium">{b.name} {b.isDemo ? <span className="ml-1 text-xs text-muted">(demo)</span> : null}</p>
                    <p className="text-xs text-muted">{b.slug} · {b.category} · {formatDate(b.createdAt)}</p>
                  </td>
                  <td className="text-xs">{b.ownerEmail || '—'}</td>
                  <td><Badge tone={b.entitlement.status}>{b.entitlement.status}</Badge></td>
                  <td>{b.scans}</td>
                  <td><Badge tone={b.status === 'active' ? 'active' : 'suspended'}>{b.status}</Badge></td>
                  <td>
                    <div className="flex flex-wrap gap-2">
                      {b.status === 'active' ? (
                        <Button size="sm" variant="danger" disabled={b.isDemo} onClick={() => act(b, 'suspend')}>Suspend</Button>
                      ) : (
                        <Button size="sm" variant="secondary" onClick={() => act(b, 'reinstate')}>Reinstate</Button>
                      )}
                      <Button size="sm" variant="secondary" disabled={b.isDemo} onClick={() => setPayFor(b)}>Record payment</Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={Boolean(payFor)} onClose={() => setPayFor(null)} title={`Record a payment for ${payFor?.name ?? ''}`}>
        <form onSubmit={markPaid} className="space-y-4">
          <Alert tone="info">This opens the next month immediately and writes an audit entry. Use it for cash, bank transfer, or a UPI payment you have checked by hand.</Alert>
          <Field label="Note" required hint="What was checked, and by whom."><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="UPI payment seen in Google Pay, ref 4123..." required /></Field>
          <Field label="UPI ID the money reached" hint="Leave blank to use the configured receiving VPA."><Input value={vpa} onChange={(e) => setVpa(e.target.value)} placeholder="vicky876@fam" /></Field>
          <Button type="submit" loading={busy} className="w-full">Record payment</Button>
        </form>
      </Modal>
    </AdminPanel>
  );
}
