import React, { useState } from 'react';
import { Alert, Badge, Button, Card, CardHeader, Field, Input, Modal, Skeleton, Stat, useToast } from '../../components/ui';
import { useBusiness } from '../../components/Layout';
import { useApiData } from '../../lib/auth';
import { api, ApiError, formatDate, formatPaise } from '../../lib/api';

interface Billing {
  plan: { amountPaise: number; trialDays: number; intervalMonths: number };
  subscription: any;
  entitlement: { status: string; entitled: boolean; inTrial: boolean; daysLeft: number | null; reason: string; trialUsed: boolean };
  nextPeriod: { start: string; end: string; amountPaise: number };
  payments: { id: string; status: string; amountPaise: number; upiReference: string | null; upiVpa: string | null; invoiceNo: string | null; periodStart: string; periodEnd: string; createdAt: string; verifiedAt: string | null; note: string | null }[];
  upi: { configured: boolean; payeeName: string };
}

export default function SubscriptionPage() {
  const { current } = useBusiness();
  const { data, loading, reload } = useApiData<Billing>(current ? `/api/businesses/${current.id}/billing` : null, [current?.id]);
  const [intent, setIntent] = useState<any>(null);
  const [intentBusy, setIntentBusy] = useState(false);
  const [trialBusy, setTrialBusy] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [reference, setReference] = useState('');
  const [payBusy, setPayBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  if (!current) return null;
  if (loading || !data) return <Skeleton className="h-80 w-full" />;

  async function startTrial() {
    setTrialBusy(true);
    setError(null);
    try {
      await api.post(`/api/businesses/${current!.id}/billing/trial`);
      toast.push('Trial started. Seven days from now.', 'success');
      reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not start the trial.');
    } finally {
      setTrialBusy(false);
    }
  }

  async function createIntent() {
    setIntentBusy(true);
    setError(null);
    try {
      const res = await api.post<{ intent: any }>(`/api/businesses/${current!.id}/billing/intent`);
      setIntent(res.intent);
      setPayOpen(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create the payment request.');
    } finally {
      setIntentBusy(false);
    }
  }

  async function submitReference(e: React.FormEvent) {
    e.preventDefault();
    setPayBusy(true);
    setError(null);
    try {
      await api.post(`/api/businesses/${current!.id}/billing/payments`, { upiReference: reference.trim(), intentId: intent?.id });
      toast.push('Reference submitted. It will be verified before your month opens.', 'success');
      setPayOpen(false);
      setReference('');
      setIntent(null);
      reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not submit that reference.');
    } finally {
      setPayBusy(false);
    }
  }

  const ent = data.entitlement;

  return (
    <div className="space-y-6">
      <div>
        <p className="eyebrow">Subscription</p>
        <h1 className="mt-1 font-display text-3xl">₹999 a month, per business</h1>
        <p className="mt-2 text-sm text-muted">Paid by UPI. Every payment is recorded with its reference and the UPI ID it reached.</p>
      </div>

      {error ? <Alert tone="danger">{error}</Alert> : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Plan" value={formatPaise(data.plan.amountPaise)} hint={`Per business, every ${data.plan.intervalMonths} month`} tone="gold" />
        <Stat label="Status" value={<span className="capitalize">{ent.status}</span>} hint={ent.daysLeft !== null ? `${ent.daysLeft} day(s) left` : ent.reason} />
        <Stat label="Next period" value={formatDate(data.nextPeriod.start)} hint={`to ${formatDate(data.nextPeriod.end)}`} />
      </div>

      {!ent.trialUsed && ent.status === 'none' ? (
        <Card className="p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="font-display text-xl">Start your 7-day free trial</h3>
              <p className="mt-1 text-sm text-muted">No payment details. Each business gets its own trial, once.</p>
            </div>
            <Button loading={trialBusy} onClick={startTrial}>Start free trial</Button>
          </div>
        </Card>
      ) : null}

      <Card className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="font-display text-xl">{ent.entitled ? 'Pay the next month' : 'Renew to unlock the dashboard'}</h3>
            <p className="mt-1 text-sm text-muted">
              {formatPaise(data.plan.amountPaise)} for {formatDate(data.nextPeriod.start)} to {formatDate(data.nextPeriod.end)}.
              {!ent.entitled ? ` ${ent.reason}` : ''}
            </p>
          </div>
          <Button variant="gold" loading={intentBusy} onClick={createIntent}>Create UPI payment</Button>
        </div>
      </Card>

      {!data.upi.configured ? (
        <Alert tone="danger" title="No receiving UPI ID is configured">
          The platform owner has not set a UPI ID yet, so no payment request can be created. Set <span className="font-mono">upi_vpa</span> in the admin settings (or the <span className="font-mono">UPI_VPA</span> environment variable) and the payment button will work. Nothing is being faked in the meantime.
        </Alert>
      ) : null}

      <Card>
        <CardHeader title="Billing history" subtitle="Every month, with the UPI ID it was paid to." />
        {data.payments.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted">No payments yet.</p>
        ) : (
          <div className="overflow-x-auto px-5 py-2 sm:px-6">
            <table className="table-base min-w-[720px]">
              <thead>
                <tr><th>Period</th><th>Amount</th><th>Reference</th><th>Paid to</th><th>Status</th><th>Receipt</th></tr>
              </thead>
              <tbody>
                {data.payments.map((p) => (
                  <tr key={p.id}>
                    <td className="whitespace-nowrap">{formatDate(p.periodStart)} – {formatDate(p.periodEnd)}</td>
                    <td>{formatPaise(p.amountPaise)}</td>
                    <td className="font-mono text-xs">{p.upiReference || '—'}</td>
                    <td className="font-mono text-xs">{p.upiVpa || '—'}</td>
                    <td><Badge tone={p.status}>{p.status}</Badge></td>
                    <td>
                      {p.status === 'verified' ? (
                        <a className="text-sm underline" href={`/api/businesses/${current.id}/billing/invoices/${p.id}.pdf`}>Download</a>
                      ) : (
                        <span className="text-xs text-muted">{p.status === 'submitted' ? 'Awaiting verification' : p.note || '—'}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="rounded-xl border border-hairline bg-white p-5 text-xs leading-relaxed text-muted">
        TapGrow records payments; it never moves money and never charges you automatically. A month opens only after an administrator verifies the reference against the UPI account.
      </div>

      <Modal open={payOpen} onClose={() => setPayOpen(false)} title="Pay by UPI">
        {intent ? (
          <div className="space-y-4">
            <div className="text-center">
              <p className="text-sm text-muted">Pay exactly</p>
              <p className="font-display text-4xl">{formatPaise(intent.amountPaise)}</p>
              <p className="mt-1 text-xs text-muted">to <span className="font-mono">{intent.payload.vpa}</span></p>
            </div>
            <img src={intent.qrDataUrl} alt="UPI payment QR" className="mx-auto h-52 w-52 rounded-xl border border-hairline" />
            <div className="rounded-xl bg-sand/60 p-4 text-xs text-ink/70">
              <p>Note: <span className="font-mono">{intent.note}</span></p>
              <p className="mt-1">Reference: <span className="font-mono">{intent.reference}</span></p>
              <p className="mt-2">Scan with Google Pay on your phone, or tap the button below if you are on it.</p>
            </div>
            <a href={intent.payload.uri} className="block"><Button variant="secondary" className="w-full">Open in UPI app</Button></a>
            <form onSubmit={submitReference} className="space-y-3 border-t border-hairline pt-4">
              <Field label="UPI reference (UTR)" hint="After paying, copy the reference from your UPI app." required>
                <Input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="412345678901" required />
              </Field>
              <Button type="submit" className="w-full" loading={payBusy}>Submit reference for verification</Button>
            </form>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
