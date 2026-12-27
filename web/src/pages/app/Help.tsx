import React, { useState } from 'react';
import { Alert, Badge, Button, Card, CardHeader, Field, Input, Select, Skeleton, Textarea, useToast } from '../../components/ui';
import { useBusiness } from '../../components/Layout';
import { useApiData } from '../../lib/auth';
import { api, ApiError, relativeTime } from '../../lib/api';

const FAQ: [string, string][] = [
  ['My QR will not scan', 'Check the print size (5.8 cm minimum), the white margin around the code, and that nothing is printed over it. Try a different phone camera.'],
  ['A customer says the page is blank', 'Open your public page from the dashboard first. If it loads for you, ask them to check their connection; the page is small and loads on slow networks.'],
  ['I paid but my dashboard is still locked', 'A payment opens the month only after the reference is verified. Check Subscription for the payment status.'],
  ['Can I change my Instagram handle?', 'Yes. Edit the link and save. Your QR and printed card keep working.'],
];

export default function HelpPage() {
  const { current } = useBusiness();
  const { data, loading, reload } = useApiData<{ tickets: any[] }>(current ? `/api/businesses/${current.id}/tickets` : null, [current?.id]);
  const [form, setForm] = useState({ subject: '', message: '', priority: 'normal' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  if (!current) return null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post(`/api/businesses/${current!.id}/tickets`, form);
      setForm({ subject: '', message: '', priority: 'normal' });
      toast.push('Ticket raised. Replies appear here.', 'success');
      reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not raise the ticket.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="eyebrow">Help &amp; support</p>
        <h1 className="mt-1 font-display text-3xl">We answer as people</h1>
        <p className="mt-2 text-sm text-muted">Tickets stay attached to this business, so you never have to explain it again.</p>
      </div>

      {error ? <Alert tone="danger">{error}</Alert> : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-6">
          <h3 className="font-display text-xl">Raise a ticket</h3>
          <form onSubmit={submit} className="mt-4 space-y-4">
            <Field label="Subject" required><Input value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} required /></Field>
            <Field label="What is happening?" required><Textarea value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} required /></Field>
            <Field label="Priority">
              <Select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
                <option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option>
              </Select>
            </Field>
            <Button type="submit" loading={busy}>Send</Button>
          </form>
        </Card>

        <div className="space-y-4">
          {FAQ.map(([q, a]) => (
            <div key={q} className="rounded-xl border border-hairline bg-white p-5">
              <p className="font-medium">{q}</p>
              <p className="mt-1.5 text-sm leading-relaxed text-muted">{a}</p>
            </div>
          ))}
        </div>
      </div>

      <Card>
        <CardHeader title="Your tickets" />
        {loading ? <div className="p-5"><Skeleton className="h-16" /></div> : (
          <div className="divide-y divide-hairline/70">
            {(data?.tickets ?? []).length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-muted">No tickets yet.</p>
            ) : (
              data!.tickets.map((t) => (
                <div key={t.id} className="px-5 py-4 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium">{t.subject}</p>
                    <div className="flex items-center gap-2"><Badge tone={t.status === 'resolved' ? 'active' : 'pending'}>{t.status}</Badge><span className="text-xs text-muted">{relativeTime(t.createdAt)}</span></div>
                  </div>
                  <p className="mt-1 text-muted">{t.message}</p>
                  {t.replies?.map((r: any, i: number) => (
                    <div key={i} className="mt-3 rounded-lg bg-sand/60 p-3">
                      <p className="text-xs font-medium">{r.is_admin ? 'TapGrow support' : 'You'}</p>
                      <p className="mt-1 text-sm">{r.body}</p>
                    </div>
                  ))}
                </div>
              ))
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
