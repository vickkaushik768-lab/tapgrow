import React, { useState } from 'react';
import { Alert, Badge, Button, Skeleton } from '../../components/ui';
import { useApiData } from '../../lib/auth';
import { api, formatDate, formatDateTime } from '../../lib/api';
import { AdminPanel } from './shared';

interface MintedLink { email: string; url: string; expiresAt: string }

/**
 * Accounts, with the two things an operator needs when someone is locked out.
 *
 * The reset link is minted here and shown once: the token is never stored, only its hash, so
 * there is nothing to look up later. It is not emailed. Copying the link out of a failed send is
 * the fallback for when the mail provider refuses, and it is read-only: nothing is resent.
 */
export default function AdminUsers() {
  const { data, loading } = useApiData<{ users: any[] }>('/api/admin/users');
  const [link, setLink] = useState<MintedLink | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const copy = async (text: string, which: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(which);
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      setError('The browser would not let the page copy. Select the text and copy it by hand.');
    }
  };

  const mint = async (u: any) => {
    setBusy(u.id);
    setError(null);
    try {
      const res = await api.post<MintedLink>(`/api/admin/users/${u.id}/password-reset`);
      setLink({ email: res.email || u.email, url: res.url, expiresAt: res.expiresAt });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <AdminPanel title="Users" subtitle="Account holders. Roles are set server-side only.">
      {error ? <div className="mb-4"><Alert tone="danger" title="That did not work">{error}</Alert></div> : null}

      <p className="mb-4 text-sm text-muted">
        A password can only be reset from here. TapGrow does not send email, so there is no
        &ldquo;forgot password&rdquo; mail for an owner to wait for: use <strong>Reset password</strong> on
        their row and pass them the link.
      </p>

      {link ? (
        <div className="mb-5">
          <Alert tone="warn" title={`Reset link for ${link.email}`}>
            <p className="mt-1 text-sm">
              This is how a person gets back in. TapGrow sends no email, so there is no self-serve
              link: you mint it here and pass it on. It is shown once and is not stored, so reloading
              this page loses it. It expires at {formatDateTime(link.expiresAt)}, works once, and signs
              the person out of every other device when they use it.
            </p>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-start">
              {/* A block, not an input: at 390 an input hides the end of the link, and the end is
                  the part that has to be copied by hand when the clipboard is blocked. */}
              <div className="w-full select-all break-all rounded-lg border border-line bg-white/70 p-2 font-mono text-xs">
                {link.url}
              </div>
              <Button type="button" variant="secondary" onClick={() => copy(link.url, 'link')}>
                {copied === 'link' ? 'Copied' : 'Copy link'}
              </Button>
            </div>
            <p className="mt-2 text-xs text-muted">Send it to them yourself. Anyone with it can set a new password until it expires.</p>
          </Alert>
        </div>
      ) : null}

      {loading ? <Skeleton className="h-40" /> : (
        <>
        <div className="space-y-3 sm:hidden">
          {data?.users.map((u) => (
            <div key={u.id} className="rounded-xl border border-line p-3">
              <div className="font-mono text-xs break-all">{u.email}</div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
                <Badge tone={u.role === 'admin' ? 'verified' : 'neutral'}>{u.role}</Badge>
                <span>{u.businesses} business{u.businesses === 1 ? '' : 'es'}</span>
                <span>Last login {u.lastLoginAt ? formatDateTime(u.lastLoginAt) : 'never'}</span>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button type="button" variant="primary" size="sm" loading={busy === u.id} onClick={() => mint(u)}>
                  Reset password
                </Button>
              </div>
            </div>
          ))}
        </div>
        <div className="hidden overflow-x-auto sm:block">
          <table className="table-base min-w-[820px]">
            <thead><tr><th>Email</th><th>Name</th><th>Role</th><th>Businesses</th><th>Joined</th><th>Last login</th><th>Locked out?</th></tr></thead>
            <tbody>
              {data?.users.map((u) => (
                <tr key={u.id}>
                  <td className="font-mono text-xs">{u.email}</td>
                  <td>{u.fullName || '—'}</td>
                  <td><Badge tone={u.role === 'admin' ? 'verified' : 'neutral'}>{u.role}</Badge></td>
                  <td>{u.businesses}</td>
                  <td className="text-xs">{formatDate(u.createdAt)}</td>
                  <td className="text-xs">{u.lastLoginAt ? formatDateTime(u.lastLoginAt) : '—'}</td>
                  <td>
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" variant="secondary" size="sm" loading={busy === u.id} onClick={() => mint(u)}>
                        Reset password
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
    </AdminPanel>
  );
}
