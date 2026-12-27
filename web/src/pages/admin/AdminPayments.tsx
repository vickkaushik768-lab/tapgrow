import React, { useState } from 'react';
import { Alert, Badge, Button, Field, Input, Modal, Skeleton, Tabs, useToast } from '../../components/ui';
import { useApiData } from '../../lib/auth';
import { api, ApiError, formatDate, formatDateTime, formatPaise } from '../../lib/api';
import { AdminPanel } from './shared';

export default function AdminPayments() {
  const [status, setStatus] = useState<'submitted' | 'verified' | 'rejected' | 'all'>('submitted');
  const path = status === 'all' ? '/api/admin/payments' : `/api/admin/payments?status=${status}`;
  const { data, loading, reload } = useApiData<{ payments: any[] }>(path, [status]);
  const [rejectFor, setRejectFor] = useState<any>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  async function verify(payment: any) {
    try {
      await api.post(`/api/admin/payments/${payment.id}/verify`);
      toast.push('Payment verified and the month opened.', 'success');
      reload();
    } catch (err) {
      toast.push(err instanceof ApiError ? err.message : 'Could not verify.', 'error');
    }
  }

  async function reject(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post(`/api/admin/payments/${rejectFor.id}/reject`, { note });
      toast.push('Payment rejected.', 'success');
      setRejectFor(null);
      setNote('');
      reload();
    } catch (err) {
      toast.push(err instanceof ApiError ? err.message : 'Could not reject.', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AdminPanel
      title="Payments"
      subtitle="UPI references submitted by businesses. Nothing is marked paid by a browser."
      action={<Tabs value={status} onChange={setStatus} tabs={[{ key: 'submitted', label: 'To verify' }, { key: 'verified', label: 'Verified' }, { key: 'rejected', label: 'Rejected' }, { key: 'all', label: 'All' }]} />}
    >
      <Alert tone="warn" title="Check the money before you verify">
        Open Google Pay and confirm the amount, the reference and the UPI ID. Verifying opens a paid month; the record keeps the UPI ID so history stays truthful if the account changes later.
      </Alert>
      <div className="mt-5 overflow-x-auto">
        {loading ? <Skeleton className="h-40" /> : (
          <table className="table-base min-w-[900px]">
            <thead><tr><th>Business</th><th>Amount</th><th>Reference</th><th>Paid to</th><th>Period</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              {data?.payments.map((p) => (
                <tr key={p.id}>
                  <td><p className="font-medium">{p.businessName}</p><p className="text-xs text-muted">{formatDateTime(p.createdAt)}</p></td>
                  <td>{formatPaise(p.amountPaise)}</td>
                  <td className="font-mono text-xs">{p.upiReference || p.txnRef || '—'}</td>
                  <td className="font-mono text-xs">{p.upiVpa || '—'}</td>
                  <td className="whitespace-nowrap text-xs">{formatDate(p.periodStart)} – {formatDate(p.periodEnd)}</td>
                  <td><Badge tone={p.status}>{p.status}</Badge></td>
                  <td>
                    {p.status === 'submitted' ? (
                      <div className="flex gap-2">
                        <Button size="sm" onClick={() => verify(p)}>Verify</Button>
                        <Button size="sm" variant="danger" onClick={() => setRejectFor(p)}>Reject</Button>
                      </div>
                    ) : <span className="text-xs text-muted">{p.invoiceNo || p.note || '—'}</span>}
                  </td>
                </tr>
              ))}
              {data?.payments.length === 0 ? <tr><td colSpan={7} className="py-8 text-center text-sm text-muted">Nothing here.</td></tr> : null}
            </tbody>
          </table>
        )}
      </div>

      <Modal open={Boolean(rejectFor)} onClose={() => setRejectFor(null)} title="Reject this payment reference">
        <form onSubmit={reject} className="space-y-4">
          <Field label="Reason (shown to the business)" required><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="No matching payment in the UPI account for this reference." required /></Field>
          <Button type="submit" variant="danger" loading={busy} className="w-full">Reject payment</Button>
        </form>
      </Modal>
    </AdminPanel>
  );
}
