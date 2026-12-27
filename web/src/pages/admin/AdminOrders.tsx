import React, { useState } from 'react';
import { Badge, Button, Card, Field, Input, Modal, Select, Skeleton, useToast } from '../../components/ui';
import { useApiData } from '../../lib/auth';
import { api, ApiError, formatDate } from '../../lib/api';
import { AdminPanel } from './shared';

export default function AdminOrders() {
  const { data, loading, reload } = useApiData<{ orders: any[] }>('/api/admin/card-orders');
  const suppliers = useApiData<{ suppliers: any[] }>('/api/admin/suppliers');
  const [active, setActive] = useState<any>(null);
  const [form, setForm] = useState({ supplierId: '', trackingCarrier: '', trackingNumber: '' });
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  async function advance(order: any, status: string) {
    try {
      await api.patch(`/api/admin/card-orders/${order.id}`, { status });
      toast.push(`Order moved to ${status.replace(/_/g, ' ')}.`, 'success');
      reload();
    } catch (err) {
      toast.push(err instanceof ApiError ? err.message : 'Could not update the order.', 'error');
    }
  }

  async function saveDetails(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.patch(`/api/admin/card-orders/${active.id}`, {
        supplierId: form.supplierId || null,
        trackingCarrier: form.trackingCarrier || null,
        trackingNumber: form.trackingNumber || null,
      });
      toast.push('Order details saved.', 'success');
      setActive(null);
      reload();
    } catch (err) {
      toast.push(err instanceof ApiError ? err.message : 'Could not save.', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AdminPanel title="Card orders" subtitle="One standard card per business. Status moves only through the allowed steps.">
      {loading ? <Skeleton className="h-40" /> : (
        <div className="space-y-4">
          {data?.orders.length === 0 ? <p className="text-sm text-muted">No card orders yet.</p> : null}
          {data?.orders.map((o) => (
            <Card key={o.id} className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-medium">{o.businessName} <span className="text-xs text-muted">· {o.category}</span></p>
                  <p className="text-xs text-muted">Ordered {formatDate(o.createdAt)} · QR {o.qrCode}</p>
                  <p className="mt-2 text-sm">{o.recipientName}, {o.addressLine1}{o.addressLine2 ? `, ${o.addressLine2}` : ''}, {o.city}, {o.state} {o.pincode} · {o.phone}</p>
                  {o.supplierName ? <p className="text-xs text-muted">Supplier: {o.supplierName}</p> : null}
                  {o.trackingNumber ? <p className="text-xs text-muted">Tracking: {o.trackingCarrier} {o.trackingNumber}</p> : null}
                </div>
                <div className="flex flex-col items-end gap-2">
                  <Badge tone={o.status === 'delivered' ? 'active' : 'pending'}>{String(o.status).replace(/_/g, ' ')}</Badge>
                  <div className="flex flex-wrap justify-end gap-2">
                    {o.allowedNext.map((next: string) => (
                      <Button key={next} size="sm" variant={next === 'canceled' ? 'danger' : 'secondary'} onClick={() => advance(o, next)}>
                        {next.replace(/_/g, ' ')}
                      </Button>
                    ))}
                    <a href={`/api/admin/card-orders/${o.id}/artwork.pdf`}><Button size="sm" variant="secondary">Artwork PDF</Button></a>
                    <a href={`/api/admin/card-orders/${o.id}/export`}><Button size="sm" variant="secondary">Export JSON</Button></a>
                    <Button size="sm" variant="ghost" onClick={() => { setActive(o); setForm({ supplierId: o.supplierId || '', trackingCarrier: o.trackingCarrier || '', trackingNumber: o.trackingNumber || '' }); }}>Assign / track</Button>
                  </div>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={Boolean(active)} onClose={() => setActive(null)} title="Supplier and tracking">
        <form onSubmit={saveDetails} className="space-y-4">
          <Field label="Supplier">
            <Select value={form.supplierId} onChange={(e) => setForm({ ...form, supplierId: e.target.value })}>
              <option value="">Not assigned</option>
              {suppliers.data?.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
          <Field label="Carrier"><Input value={form.trackingCarrier} onChange={(e) => setForm({ ...form, trackingCarrier: e.target.value })} placeholder="India Post / Delhivery" /></Field>
          <Field label="Tracking number"><Input value={form.trackingNumber} onChange={(e) => setForm({ ...form, trackingNumber: e.target.value })} /></Field>
          <Button type="submit" loading={busy} className="w-full">Save</Button>
        </form>
      </Modal>
    </AdminPanel>
  );
}
