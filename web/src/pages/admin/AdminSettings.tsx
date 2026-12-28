import React, { useState } from 'react';
import { Alert, Badge, Button, Card, Field, Input, Skeleton, useToast } from '../../components/ui';
import { useApiData } from '../../lib/auth';
import { api, ApiError } from '../../lib/api';
import { AdminPanel } from './shared';

export default function AdminSettings() {
  const { data, loading, reload } = useApiData<{ settings: any[] }>('/api/admin/settings');
  const integrations = useApiData<any>('/api/admin/integrations');
  const [form, setForm] = useState({ key: '', value: '' });
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  const setting = (key: string) => data?.settings.find((s) => s.key === key)?.value ?? '';

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.put('/api/admin/settings', form);
      toast.push('Setting saved.', 'success');
      setForm({ key: '', value: '' });
      reload();
      integrations.reload();
    } catch (err) {
      toast.push(err instanceof ApiError ? err.message : 'Could not save.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function saveKey(key: string, value: string) {
    try {
      await api.put('/api/admin/settings', { key, value });
      toast.push(`${key} saved.`, 'success');
      reload();
      integrations.reload();
    } catch (err) {
      toast.push(err instanceof ApiError ? err.message : 'Could not save.', 'error');
    }
  }

  const [vpa, setVpa] = useState<string | null>(null);
  const [payee, setPayee] = useState<string | null>(null);

  return (
    <AdminPanel title="Platform settings" subtitle="Configuration that changes without a rebuild.">
      {loading ? <Skeleton className="h-40" /> : (
        <div className="space-y-6">
          <Card className="p-5">
            <h2 className="font-display text-xl">Receiving UPI account</h2>
            <p className="mt-1 text-sm text-muted">This is read on every payment request. Changing it does not change any past record: each payment keeps the UPI ID it was actually paid to.</p>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="UPI ID (VPA)" hint={setting('upi_vpa') ? `Currently ${setting('upi_vpa')}` : 'Not set in the database; the UPI_VPA environment variable is used.'}>
                <Input value={vpa ?? setting('upi_vpa')} onChange={(e) => setVpa(e.target.value)} placeholder="vicky876@fam" />
              </Field>
              <Field label="Payee name" hint="Shown in the payer's UPI app.">
                <Input value={payee ?? setting('upi_payee_name')} onChange={(e) => setPayee(e.target.value)} placeholder="TapGrow" />
              </Field>
            </div>
            <div className="mt-3 flex gap-2">
              <Button size="sm" onClick={() => saveKey('upi_vpa', vpa ?? setting('upi_vpa'))}>Save UPI ID</Button>
              <Button size="sm" variant="secondary" onClick={() => saveKey('upi_payee_name', payee ?? setting('upi_payee_name'))}>Save payee name</Button>
            </div>
          </Card>

          <Card className="p-5">
            <h2 className="font-display text-xl">All settings</h2>
            <table className="table-base mt-3">
              <thead><tr><th>Key</th><th>Value</th><th>Updated</th></tr></thead>
              <tbody>
                {data?.settings.map((s) => (
                  <tr key={s.key}><td className="font-mono text-xs">{s.key}</td><td>{s.value}</td><td className="text-xs text-muted">{s.updatedAt?.slice(0, 10)}</td></tr>
                ))}
              </tbody>
            </table>
            <form onSubmit={save} className="mt-4 flex flex-wrap items-end gap-3">
              <Field label="Key"><Input value={form.key} onChange={(e) => setForm({ ...form, key: e.target.value })} placeholder="support_email" required /></Field>
              <Field label="Value"><Input value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} placeholder="support@tapgrow.in" required /></Field>
              <Button type="submit" loading={busy}>Save</Button>
            </form>
          </Card>

          <Card className="p-5">
            <h2 className="font-display text-xl">Integration status</h2>
            <div className="mt-3 space-y-3">
              {integrations.data
                ? Object.entries(integrations.data.integrations as Record<string, any>).map(([key, value]) => (
                    <div key={key} className="rounded-xl border border-hairline p-4">
                      <div className="flex items-center justify-between">
                        <p className="font-medium capitalize">{key}</p>
                        <Badge tone={value.configured ? 'active' : 'rejected'}>{value.configured ? 'configured' : 'blocked'}</Badge>
                      </div>
                      <p className="mt-1 text-xs text-muted">{value.note}</p>
                    </div>
                  ))
                : null}
            </div>
          </Card>

          <Alert tone="warn" title="Credentials are the owner's to supply">
            UPI_VPA and the Supabase keys are entered by the platform owner. TapGrow sends no email, so there is no mail provider key to set. This panel can set the receiving UPI ID because it is a business setting, not a secret. Never paste a password, API secret or bank credential into this field.
          </Alert>
        </div>
      )}
    </AdminPanel>
  );
}
