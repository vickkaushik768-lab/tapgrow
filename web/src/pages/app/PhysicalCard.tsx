import React, { useState } from 'react';
import { Alert, Badge, Button, Card, CardHeader, Field, Input, Skeleton, Textarea, useToast } from '../../components/ui';
import { useBusiness } from '../../components/Layout';
import { useApiData } from '../../lib/auth';
import { api, ApiError, formatDate } from '../../lib/api';

const FLOW = ['pending', 'confirmed', 'artwork_generated', 'manufacturing', 'quality_check', 'dispatched', 'delivered'];

export default function PhysicalCard() {
  const { current } = useBusiness();
  const { data, loading, reload } = useApiData<{ orders: any[] }>(current ? `/api/businesses/${current.id}/card-orders` : null, [current?.id]);
  const [form, setForm] = useState({ recipientName: '', phone: '', addressLine1: '', addressLine2: '', city: '', state: '', pincode: '', notes: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  if (!current) return null;
  if (loading || !data) return <Skeleton className="h-64 w-full" />;

  const order = data.orders[0];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post(`/api/businesses/${current!.id}/card-orders`, form);
      toast.push('Card order placed. We will update the status here.', 'success');
      reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not place the order.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="eyebrow">Physical card</p>
        <h1 className="mt-1 font-display text-3xl">One card, included</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">A single standard premium display card ships with your subscription. No variants, no upgrades, no extra products.</p>
      </div>

      {error ? <Alert tone="danger">{error}</Alert> : null}

      {order ? (
        <Card>
          <CardHeader title="Your card order" subtitle={`Placed ${formatDate(order.createdAt)}`} action={<Badge tone={order.status === 'delivered' ? 'active' : 'pending'}>{String(order.status).replace(/_/g, ' ')}</Badge>} />
          <div className="px-5 py-5 sm:px-6">
            <ol className="grid gap-2 sm:grid-cols-4">
              {FLOW.map((step, i) => {
                const currentIndex = FLOW.indexOf(order.status);
                const done = currentIndex >= i;
                return (
                  <li key={step} className={`rounded-xl border px-3 py-2.5 text-xs ${done ? 'border-champagne/40 bg-champagne/10 text-[#6d5423]' : 'border-hairline text-muted'}`}>
                    <span className="block font-medium capitalize">{step.replace(/_/g, ' ')}</span>
                  </li>
                );
              })}
            </ol>
            <div className="mt-5 grid gap-2 text-sm sm:grid-cols-2">
              <p><span className="text-muted">Ship to:</span> {order.recipientName}, {order.addressLine1}{order.addressLine2 ? `, ${order.addressLine2}` : ''}, {order.city}, {order.state} {order.pincode}</p>
              <p><span className="text-muted">Phone:</span> {order.phone}</p>
              {order.trackingNumber ? <p><span className="text-muted">Tracking:</span> {order.trackingCarrier} · {order.trackingNumber}</p> : null}
              {order.dispatchedAt ? <p><span className="text-muted">Dispatched:</span> {formatDate(order.dispatchedAt)}</p> : null}
            </div>
            {order.status !== 'delivered' ? (
              <p className="mt-4 text-xs text-muted">While the card is being made, print the QR from My QR and put it on the counter. The printed card carries the same code.</p>
            ) : null}
          </div>
        </Card>
      ) : (
        <Card className="p-6 sm:p-8">
          <h3 className="font-display text-2xl">Where should we send it?</h3>
          <p className="mt-1 text-sm text-muted">One standard A6 card, matte black with a champagne border and your QR printed on it.</p>
          <form onSubmit={submit} className="mt-6 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Recipient name" required><Input value={form.recipientName} onChange={(e) => setForm({ ...form, recipientName: e.target.value })} required /></Field>
              <Field label="Phone" required><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="9876543210" required /></Field>
            </div>
            <Field label="Address line 1" required><Input value={form.addressLine1} onChange={(e) => setForm({ ...form, addressLine1: e.target.value })} placeholder="Shop name, street" required /></Field>
            <Field label="Address line 2"><Input value={form.addressLine2} onChange={(e) => setForm({ ...form, addressLine2: e.target.value })} placeholder="Landmark, area" /></Field>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="City" required><Input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} required /></Field>
              <Field label="State" required><Input value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} required /></Field>
              <Field label="PIN code" required><Input value={form.pincode} onChange={(e) => setForm({ ...form, pincode: e.target.value })} inputMode="numeric" required /></Field>
            </div>
            <Field label="Notes for the courier"><Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Open after 11am, ask for the manager" /></Field>
            <Button type="submit" loading={busy} size="lg">Request my card</Button>
          </form>
        </Card>
      )}
    </div>
  );
}
