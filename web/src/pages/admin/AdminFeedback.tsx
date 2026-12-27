import React, { useState } from 'react';
import { Badge, Button, Card, Select, Skeleton, Textarea, useToast } from '../../components/ui';
import { useApiData } from '../../lib/auth';
import { api, ApiError, relativeTime } from '../../lib/api';
import { AdminPanel } from './shared';

const STATUS_TONE: Record<string, 'neutral' | 'warn' | 'success'> = {
  new: 'warn',
  read: 'neutral',
  resolved: 'success',
};

export default function AdminFeedback() {
  const { data, loading, reload } = useApiData<{ feedback: any[] }>('/api/admin/feedback');
  const toast = useToast();
  const [busyId, setBusyId] = useState<string | null>(null);

  async function setStatus(id: string, status: string) {
    setBusyId(id);
    try {
      await api.patch(`/api/admin/feedback/${id}`, { status });
      toast.push('Feedback updated.', 'success');
      reload();
    } catch (err) {
      toast.push(err instanceof ApiError ? err.message : 'Could not update the feedback.', 'error');
    } finally {
      setBusyId(null);
    }
  }

  const rows = data?.feedback ?? [];

  return (
    <AdminPanel title="Private feedback" subtitle="Feedback left on public pages. This never touches Google reviews.">
      {loading ? <Skeleton className="h-40" /> : rows.length === 0 ? (
        <Card className="p-6"><p className="text-sm text-muted">No feedback yet.</p></Card>
      ) : (
        <div className="space-y-3">
          {rows.map((f) => (
            <Card key={f.id} className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium">{f.businessName || 'Unknown business'}</p>
                  <p className="text-xs text-muted">
                    {f.name || 'Anonymous'}{f.phone ? ` · ${f.phone}` : ''} · {relativeTime(f.createdAt)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={STATUS_TONE[f.status] || 'neutral'}>{f.status}</Badge>
                  <Select
                    value={f.status}
                    disabled={busyId === f.id}
                    onChange={(e) => setStatus(f.id, e.target.value)}
                    aria-label="Feedback status"
                    className="w-32"
                  >
                    <option value="new">New</option>
                    <option value="read">Read</option>
                    <option value="resolved">Resolved</option>
                  </Select>
                </div>
              </div>
              <p className="mt-2 text-sm text-ink/80">{f.message || 'No message left.'}</p>
              {typeof f.rating === 'number' ? <p className="mt-1 text-xs text-muted">Self-reported rating: {f.rating}/5</p> : null}
            </Card>
          ))}
        </div>
      )}
    </AdminPanel>
  );
}
