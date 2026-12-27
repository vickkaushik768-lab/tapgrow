import React, { useState } from 'react';
import { Badge, Button, Card, Field, Input, Select, Skeleton, Textarea, useToast } from '../../components/ui';
import { useApiData } from '../../lib/auth';
import { api, ApiError, relativeTime } from '../../lib/api';
import { AdminPanel } from './shared';

export default function AdminTickets() {
  const { data, loading, reload } = useApiData<{ tickets: any[] }>('/api/admin/tickets');
  const [replyFor, setReplyFor] = useState<any>(null);
  const [body, setBody] = useState('');
  const [status, setStatus] = useState('pending');
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post(`/api/admin/tickets/${replyFor.id}/reply`, { body, status });
      toast.push('Reply sent.', 'success');
      setReplyFor(null);
      setBody('');
      reload();
    } catch (err) {
      toast.push(err instanceof ApiError ? err.message : 'Could not reply.', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AdminPanel title="Support" subtitle="Tickets raised by businesses.">
      {loading ? <Skeleton className="h-40" /> : (
        <div className="space-y-3">
          {data?.tickets.length === 0 ? <p className="text-sm text-muted">No tickets.</p> : null}
          {data?.tickets.map((t) => (
            <Card key={t.id} className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-medium">{t.subject}</p>
                  <p className="text-xs text-muted">{t.businessName || 'No business'} · {t.ownerEmail} · {relativeTime(t.createdAt)}</p>
                  <p className="mt-2 text-sm text-ink/75">{t.message}</p>
                  {t.replies?.map((r: any, i: number) => (
                    <div key={i} className="mt-2 rounded-lg bg-sand/60 p-3 text-sm">
                      <p className="text-xs font-medium">{r.is_admin ? 'Support' : 'Business'}</p>
                      <p>{r.body}</p>
                    </div>
                  ))}
                </div>
                <div className="flex flex-col items-end gap-2">
                  <Badge tone={t.status === 'resolved' ? 'active' : 'pending'}>{t.status}</Badge>
                  <Button size="sm" variant="secondary" onClick={() => setReplyFor(t)}>Reply</Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {replyFor ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-0 sm:items-center sm:p-6">
          <form onSubmit={send} className="w-full max-w-lg space-y-4 rounded-t-3xl bg-white p-6 sm:rounded-2xl">
            <p className="font-display text-xl">Reply to {replyFor.subject}</p>
            <Field label="Reply" required><Textarea value={body} onChange={(e) => setBody(e.target.value)} required /></Field>
            <Field label="Set status">
              <Select value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="pending">Pending</option><option value="open">Open</option><option value="resolved">Resolved</option>
              </Select>
            </Field>
            <div className="flex justify-end gap-3">
              <Button type="button" variant="ghost" onClick={() => setReplyFor(null)}>Cancel</Button>
              <Button type="submit" loading={busy}>Send reply</Button>
            </div>
          </form>
        </div>
      ) : null}
    </AdminPanel>
  );
}
