import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, BuildLine, Button, Field, Input, PasswordInput } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { api, ApiError } from '../../lib/api';

function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle: string; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_1.1fr]">
      <div className="hidden flex-col justify-between bg-ink p-12 text-cream lg:flex">
        <Link to="/" className="font-display text-2xl tracking-[0.1em] text-cream">TAPGROW</Link>
        <div>
          <p className="eyebrow text-champagne/70">Scan. Connect. Grow.</p>
          <p className="mt-5 max-w-sm font-display text-4xl leading-tight text-cream">One code. One page. Every way your customers reach you.</p>
          <p className="mt-5 max-w-sm text-sm leading-relaxed text-cream/50">₹999 a month per business after a seven-day trial. Your QR code and your page, ready to print yourself.</p>
        </div>
        <p className="text-xs text-cream/30">© {new Date().getFullYear()} TapGrow</p>
      </div>
      <div className="flex items-center justify-center bg-cream px-5 py-14 sm:px-10">
        <div className="w-full max-w-md">
          <Link to="/" className="mb-8 block font-display text-xl tracking-[0.1em] lg:hidden">TAPGROW</Link>
          <h1 className="display-2 text-[2.2rem]">{title}</h1>
          <p className="mt-2 text-sm text-muted">{subtitle}</p>
          <div className="mt-8 space-y-4">{children}</div>
          {footer ? <div className="mt-6 text-sm text-muted">{footer}</div> : null}
          {/* Which build is this? The one line that answers it without a support round trip. */}
          <BuildLine className="mt-8" />
        </div>
      </div>
    </div>
  );
}

export function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      // A password has no meaningful surrounding spaces; trimming here stops a keyboard's
      // trailing space from making a correct password look wrong.
      const user = await login(form.email, form.password.trim());
      const next = params.get('next');
      navigate(next || (user.role === 'admin' ? '/admin' : '/app'), { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not sign in.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell title="Welcome back." subtitle="Sign in to your business dashboard." footer={<>New to TapGrow? <Link to="/register" className="link-quiet">Create an account</Link></>}>
      <form onSubmit={submit} className="space-y-4">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <Field label="Email"><Input type="email" autoComplete="email" inputMode="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></Field>
        <Field label="Password"><PasswordInput autoComplete="current-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required /></Field>
        <Button type="submit" className="w-full" loading={busy} size="lg">Sign in</Button>
        <p className="text-center text-sm"><Link to="/forgot-password" className="link-quiet">Forgot your password?</Link></p>
      </form>
    </AuthShell>
  );
}

export function Register() {
  const { register } = useAuth();
  const navigate = useNavigate();
  React.useEffect(() => {
    const ref = new URLSearchParams(window.location.search).get('ref');
    if (!ref) return;
    const code = ref.trim().toUpperCase();
    localStorage.setItem('tg_ref', code);
    // Count the visit once, on the server, with no personal data attached.
    void api.post('/api/public/referral-visit', { code }).catch(() => undefined);
  }, []);
  const [form, setForm] = useState({ fullName: '', email: '', password: '' });
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const password = form.password.trim();
    if (password !== confirm.trim()) {
      setError('Those two passwords are not the same. Type the same password in both boxes.');
      setBusy(false);
      return;
    }
    try {
      await register({ ...form, password });
      navigate('/app/onboarding', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create the account.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell title="Create your account." subtitle="Seven days free. One business to start; add more whenever you like." footer={<>Already have an account? <Link to="/login" className="link-quiet">Sign in</Link></>}>
      <form onSubmit={submit} className="space-y-4">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <Field label="Your name" required><Input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} autoComplete="name" required /></Field>
        <Field label="Email" required><Input type="email" inputMode="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="email" required /></Field>
        <Field label="Password" hint="At least 10 characters, with a letter and a number." required><PasswordInput value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="new-password" required minLength={10} /></Field>
        <Field label="Confirm password" hint="Type it again, so a typo cannot lock you out." required><PasswordInput value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required minLength={10} /></Field>
        <Button type="submit" className="w-full" size="lg" loading={busy}>Create account</Button>
        <p className="text-center text-xs text-muted">By continuing you agree to the <Link to="/legal/terms" className="link-quiet">terms</Link> and <Link to="/legal/privacy" className="link-quiet">privacy policy</Link>.</p>
      </form>
    </AuthShell>
  );
}

export function VerifyEmail() {
  const [params] = useSearchParams();
  const [state, setState] = useState<'idle' | 'ok' | 'error'>(params.get('token') ? 'idle' : 'error');
  const [message, setMessage] = useState(params.get('token') ? '' : 'This link is missing its token.');
  const [busy, setBusy] = useState(false);

  React.useEffect(() => {
    const token = params.get('token');
    if (!token) return;
    setBusy(true);
    api.post('/api/auth/verify-email', { token })
      .then(() => setState('ok'))
      .catch((err) => { setState('error'); setMessage(err instanceof ApiError ? err.message : 'That link did not work.'); })
      .finally(() => setBusy(false));
  }, [params]);

  return (
    <AuthShell title="Email confirmation" subtitle="Confirming the address on your TapGrow account.">
      {busy ? <p className="text-sm text-muted">Checking your link…</p> : null}
      {state === 'ok' ? <Alert tone="success" title="Email confirmed">You can close this page and continue in your dashboard.</Alert> : null}
      {state === 'error' ? <Alert tone="danger" title="Link not accepted">{message}</Alert> : null}
      <Link to="/app"><Button className="w-full">Go to dashboard</Button></Link>
    </AuthShell>
  );
}

export function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <AuthShell title="Reset your password." subtitle="We will email you a link that works once, for one hour." footer={<Link to="/login" className="link-quiet">Back to sign in</Link>}>
      {sent ? <Alert tone="success">If that address has an account, a reset link is on its way.</Alert> : null}
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await api.post('/api/auth/password-reset/request', { email });
            setSent(true);
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label="Email"><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></Field>
        <Button type="submit" className="w-full" loading={busy}>Send reset link</Button>
      </form>
    </AuthShell>
  );
}

export function ResetPassword() {
  const [params] = useSearchParams();
  const [password, setPassword] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const token = params.get('token') || '';
  return (
    <AuthShell title="Choose a new password." subtitle="This will sign out your other sessions." footer={<Link to="/login" className="link-quiet">Back to sign in</Link>}>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {done ? <Alert tone="success" title="Password changed">Sign in with your new password.</Alert> : null}
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await api.post('/api/auth/password-reset/confirm', { token, password });
            setDone(true);
          } catch (err) {
            setError(err instanceof ApiError ? err.message : 'Could not reset the password.');
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label="New password" hint="At least 10 characters, with a letter and a number."><Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={10} required /></Field>
        <Button type="submit" className="w-full" loading={busy} disabled={!token}>Change password</Button>
        {!token ? <p className="text-xs text-danger">This page needs the link from your email.</p> : null}
      </form>
    </AuthShell>
  );
}
