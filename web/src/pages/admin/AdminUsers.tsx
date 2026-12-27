import React from 'react';
import { Badge, Skeleton } from '../../components/ui';
import { useApiData } from '../../lib/auth';
import { formatDate, formatDateTime } from '../../lib/api';
import { AdminPanel } from './shared';

export default function AdminUsers() {
  const { data, loading } = useApiData<{ users: any[] }>('/api/admin/users');
  return (
    <AdminPanel title="Users" subtitle="Account holders. Roles are set server-side only.">
      {loading ? <Skeleton className="h-40" /> : (
        <div className="overflow-x-auto">
          <table className="table-base min-w-[760px]">
            <thead><tr><th>Email</th><th>Name</th><th>Role</th><th>Businesses</th><th>Verified</th><th>Joined</th><th>Last login</th></tr></thead>
            <tbody>
              {data?.users.map((u) => (
                <tr key={u.id}>
                  <td className="font-mono text-xs">{u.email}</td>
                  <td>{u.fullName || '—'}</td>
                  <td><Badge tone={u.role === 'admin' ? 'verified' : 'neutral'}>{u.role}</Badge></td>
                  <td>{u.businesses}</td>
                  <td>{u.emailVerified ? 'Yes' : 'No'}</td>
                  <td className="text-xs">{formatDate(u.createdAt)}</td>
                  <td className="text-xs">{u.lastLoginAt ? formatDateTime(u.lastLoginAt) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AdminPanel>
  );
}
