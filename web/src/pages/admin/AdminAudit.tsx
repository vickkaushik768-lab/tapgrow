import React from 'react';
import { Skeleton } from '../../components/ui';
import { useApiData } from '../../lib/auth';
import { formatDateTime } from '../../lib/api';
import { AdminPanel } from './shared';

export default function AdminAudit() {
  const { data, loading } = useApiData<{ logs: any[] }>('/api/admin/audit-logs');
  return (
    <AdminPanel title="Audit logs" subtitle="Every privileged action, with who did it and when.">
      {loading ? <Skeleton className="h-40" /> : (
        <div className="overflow-x-auto">
          <table className="table-base min-w-[820px]">
            <thead><tr><th>When</th><th>Action</th><th>Actor</th><th>Entity</th><th>Details</th></tr></thead>
            <tbody>
              {data?.logs.map((l) => (
                <tr key={l.id}>
                  <td className="whitespace-nowrap text-xs">{formatDateTime(l.createdAt)}</td>
                  <td className="font-mono text-xs">{l.action}</td>
                  <td className="text-xs">{l.actorEmail || 'system'}</td>
                  <td className="text-xs">{l.entityType}{l.entityId ? ` · ${String(l.entityId).slice(0, 8)}` : ''}</td>
                  <td className="max-w-[280px] truncate text-xs text-muted">{l.metadata ? JSON.stringify(l.metadata) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AdminPanel>
  );
}
