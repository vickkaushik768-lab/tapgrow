import React, { useState } from 'react';
import { Alert, BuildLine, Button, Card, CardHeader, Field, Input, Skeleton, useToast } from '../../components/ui';
import { useBusiness } from '../../components/Layout';
import { useApiData, useAuth } from '../../lib/auth';
import { api, ApiError, relativeTime } from '../../lib/api';

export default function SettingsPage() {
  const { user, refresh } = useAuth();
  const { current } = useBusiness();
  const { data, loading } = useApiData<{ notifications: any[] }>('/api/notifications');
  const [profile, setProfile] = useState({ fullName: user?.fullName || '', phone: '' });
  const [passwords, setPasswords] = useState({ currentPassword: '', newPassword: '' });
  const [busy, setBusy] = useState(false);
  const [pwBusy, setPwBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  if (!user) return null;

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.patch('/api/auth/profile', { fullName: profile.fullName, phone: profile.phone || null });
      await refresh();
      toast.push('Profile saved.', 'success');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save your profile.');
    } finally {
      setBusy(false);
    }
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwBusy(true);
    setError(null);
    try {
      await api.post('/api/auth/change-password', passwords);
      setPasswords({ currentPassword: '', newPassword: '' });
      toast.push('Password changed. Other sessions were signed out.', 'success');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not change the password.');
    } finally {
      setPwBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="eyebrow">Settings</p>
        <h1 className="mt-1 font-display text-3xl">Account</h1>
        <p className="mt-2 text-sm text-muted">{user.email} {user.emailVerified ? '· verified' : '· email not verified'}</p>
      </div>

      {error ? <Alert tone="danger">{error}</Alert> : null}
      {!user.emailVerified ? (
        <Alert
          tone="warn"
          title="Confirm your email"
          action={<Button size="sm" variant="secondary" onClick={async () => { await api.post('/api/auth/resend-verification'); toast.push('Confirmation email sent.', 'success'); }}>Resend link</Button>}
        >
          Confirming your address lets us send receipts and password resets reliably.
        </Alert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-6">
          <h3 className="font-display text-xl">Your details</h3>
          <form onSubmit={saveProfile} className="mt-4 space-y-4">
            <Field label="Name"><Input value={profile.fullName} onChange={(e) => setProfile({ ...profile, fullName: e.target.value })} required /></Field>
            <Field label="Phone" hint="Optional. Used only for card delivery questions."><Input value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} /></Field>
            <Button type="submit" loading={busy}>Save</Button>
          </form>
        </Card>

        <Card className="p-6">
          <h3 className="font-display text-xl">Password</h3>
          <form onSubmit={changePassword} className="mt-4 space-y-4">
            <Field label="Current password"><Input type="password" value={passwords.currentPassword} onChange={(e) => setPasswords({ ...passwords, currentPassword: e.target.value })} required /></Field>
            <Field label="New password" hint="At least 10 characters, with a letter and a number."><Input type="password" value={passwords.newPassword} onChange={(e) => setPasswords({ ...passwords, newPassword: e.target.value })} minLength={10} required /></Field>
            <Button type="submit" loading={pwBusy}>Change password</Button>
          </form>
        </Card>
      </div>

      <Card>
        <CardHeader title="Notifications" subtitle="Payment, card and support updates." />
        {loading ? <div className="p-5"><Skeleton className="h-20" /></div> : (
          <div className="divide-y divide-hairline/70">
            {(data?.notifications ?? []).length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-muted">Nothing yet.</p>
            ) : (
              data!.notifications.map((n) => (
                <div key={n.id} className="flex items-start justify-between gap-3 px-5 py-3 text-sm">
                  <div>
                    <p className="font-medium">{n.title}</p>
                    <p className="text-xs text-muted">{n.body}</p>
                  </div>
                  <span className="whitespace-nowrap text-xs text-muted">{relativeTime(n.createdAt)}</span>
                </div>
              ))
            )}
          </div>
        )}
      </Card>

      <Card className="p-6">
        <h3 className="font-display text-xl">App version</h3>
        <p className="mt-2 text-sm text-muted">Quote this when you report a problem, so the build is never in doubt.</p>
        <BuildLine className="mt-2" />
      </Card>

      <Card className="p-6">
        <h3 className="font-display text-xl">Data</h3>
        <p className="mt-2 text-sm text-muted">Ask for an export or deletion of your business data from Help &amp; Support. Financial records are kept as long as Indian tax law requires.</p>
      </Card>
    </div>
  );
}
