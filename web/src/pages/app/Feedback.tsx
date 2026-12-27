import React, { useState } from 'react';
import { Badge, Button, Card, CardHeader, Skeleton, Textarea, useToast } from '../../components/ui';
import { useBusiness } from '../../components/Layout';
import { useApiData } from '../../lib/auth';
import { api, ApiError, relativeTime } from '../../lib/api';

const STATUS_TONE: Record<string, 'neutral' | 'warn' | 'success'> = { new: 'warn', read: 'neutral', resolved: 'success' };

export default function FeedbackPage() {
  const { current } = useBusiness();
  const { data, loading, reload } = useApiData<{ feedback: any[] }>(
    current ? `/api/businesses/${current.id}/feedback` : null,
    [current?.id],
  );
  const toast = useToast();
  const [replyFor, setReplyFor] = useState<string | null>(null);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);

  if (!current) return null;
  const rows = data?.feedback ?? [];

  async function setStatus(id: string, status: string) {
    try {
      await api.patch(`/api/businesses/${current!.id}/feedback/${id}`, { status });
      reload();
    } catch (err) {
      toast.push(err instanceof ApiError ? err.message : 'Could not update that.', 'error');
    }
  }

  async function sendReply(e: React.FormEvent, id: string) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post(`/api/businesses/${current!.id}/feedback/${id}/replies`, { body });
      toast.push('Reply saved.', 'success');
      setReplyFor(null);
      setBody('');
      reload();
    } catch (err) {
      toast.push(err instanceof ApiError ? err.message : 'Could not save the reply.', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="eyebrow">Feedback</p>
        <h1 className="mt-1 font-display text-3xl">What customers told you privately</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          Feedback left through the private form on your page. It is separate from Google reviews: you cannot filter it, and nobody is
          asked to leave a review first.
        </p>
      </div>

      <Card>
        <CardHeader title={`${rows.length} message${rows.length === 1 ? '' : 's'}`} subtitle="Newest first." />
        {loading ? <Skeleton className="h-32" /> : rows.length === 0 ? (
          <p className="text-sm text-muted">Nothing yet. Customers can leave feedback from your public page.</p>
        ) : (
          <div className="space-y-4">
            {rows.map((f) => (
              <div key={f.id} className="rounded-xl border border-hairline p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium">{f.name || 'Anonymous'}</p>
                    <p className="text-xs text-muted">
                      {f.phone ? `${f.phone} · ` : ''}{relativeTime(f.createdAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={STATUS_TONE[f.status] || 'neutral'}>{f.status}</Badge>
                    {f.status !== 'resolved' ? (
                      <Button type="button" variant="ghost" size="sm" onClick={() => setStatus(f.id, 'resolved')}>Mark resolved</Button>
                    ) : null}
                    <Button type="button" variant="ghost" size="sm" onClick={() => { setReplyFor(replyFor === f.id ? null : f.id); setBody(''); }}>
                      {replyFor === f.id ? 'Cancel' : 'Reply'}
                    </Button>
                  </div>
                </div>
                <p className="mt-2 text-sm text-ink/80">{f.message || 'No message left.'}</p>
                {f.replies?.length ? (
                  <div className="mt-3 space-y-2 border-l-2 border-hairline pl-3">
                    {f.replies.map((r: any, i: number) => (
                      <p key={i} className="text-sm text-ink/70">{r.body}</p>
                    ))}
                  </div>
                ) : null}
                {replyFor === f.id ? (
                  <form className="mt-3 space-y-2" onSubmit={(e) => sendReply(e, f.id)}>
                    <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} placeholder="Reply to this customer" required />
                    <Button type="submit" size="sm" loading={busy} disabled={body.trim().length === 0}>Save reply</Button>
                  </form>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
