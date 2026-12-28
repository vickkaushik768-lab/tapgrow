import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BusinessForm, emptyBusiness, type BusinessFormValues } from '../../components/BusinessForm';
import { Alert, Button, Card } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { Brand } from '../../components/Layout';

const steps = ['Business profile', 'Generate QR', 'Start trial'];

export default function Onboarding() {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [created, setCreated] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create(values: BusinessFormValues) {
    setBusy(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== ''));
      const ref = localStorage.getItem('tg_ref');
      if (ref) payload.referralCode = ref;
      const res = await api.post<any>('/api/businesses', payload);
      setCreated(res);
      localStorage.setItem('tg_business', res.business.id);
      setStep(1);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create the business.');
    } finally {
      setBusy(false);
    }
  }

  async function startTrial() {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/api/businesses/${created.business.id}/billing/trial`);
      await api.post(`/api/businesses/${created.business.id}/publish`, { published: true });
      navigate('/app', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not start the trial.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-sand/40">
      <header className="border-b border-hairline bg-white">
        <div className="container-page flex h-[74px] items-center justify-between">
          <Brand />
          <Link to="/app" className="text-sm text-muted hover:text-ink">Skip to dashboard</Link>
        </div>
      </header>
      <div className="container-page max-w-3xl py-10">
        <div className="mb-8 flex items-center gap-3">
          {steps.map((label, i) => (
            <div key={label} className="flex flex-1 items-center gap-3">
              <span className={`flex h-7 w-7 items-center justify-center rounded-full text-xs ${i <= step ? 'bg-ink text-cream' : 'border border-hairline bg-white text-muted'}`}>{i + 1}</span>
              <span className={`text-xs ${i === step ? 'font-medium text-ink' : 'text-muted'}`}>{label}</span>
              {i < steps.length - 1 ? <span className={`h-px flex-1 ${i < step ? 'bg-champagne' : 'bg-hairline'}`} /> : null}
            </div>
          ))}
        </div>

        {error ? <div className="mb-5"><Alert tone="danger">{error}</Alert></div> : null}

        {step === 0 ? (
          <Card className="p-6 sm:p-8">
            <h1 className="font-display text-3xl">Tell us about the business.</h1>
            <p className="mt-2 text-sm text-muted">This becomes your public page. You can change every field later.</p>
            <div className="mt-7">
              <BusinessForm initial={emptyBusiness} submitLabel={busy ? 'Creating…' : 'Create business'} onSubmit={create} />
            </div>
          </Card>
        ) : null}

        {step === 1 && created ? (
          <Card className="p-6 text-center sm:p-10">
            <p className="eyebrow">Your QR is ready</p>
            <h1 className="mt-3 font-display text-3xl">{created.business.name}</h1>
            <img src={`/api/businesses/${created.business.id}/qr.png`} alt="Your QR code" className="mx-auto mt-6 h-56 w-56 rounded-xl border border-hairline bg-white p-2" />
            <p className="mt-4 break-all font-mono text-xs text-muted">{created.qr.url}</p>
            <p className="mx-auto mt-4 max-w-md text-sm text-muted">
              This code is permanent. If you change your Instagram or website later, the code you printed keeps working.
            </p>
            <div className="mt-7 flex flex-wrap justify-center gap-3">
              <a href={`/api/businesses/${created.business.id}/qr.png`} download><Button variant="secondary">Download PNG</Button></a>
              <a href={`/api/businesses/${created.business.id}/qr.pdf`} download><Button variant="secondary">Print-ready PDF</Button></a>
              <Button onClick={() => setStep(2)}>Continue</Button>
            </div>
          </Card>
        ) : null}

        {step === 2 && created ? (
          <Card className="p-6 text-center sm:p-10">
            <p className="eyebrow">Last step</p>
            <h1 className="mt-3 font-display text-3xl">Start your 7-day free trial.</h1>
            <p className="mx-auto mt-3 max-w-md text-sm text-muted">
              Every feature unlocks for seven days. No card details, no payment now. Each business gets its own trial.
            </p>
            <ul className="mx-auto mt-6 max-w-sm space-y-2 text-left text-sm text-ink/75">
              {['Dashboard and analytics', 'Edit your page any time', 'Download your QR as PNG, SVG or PDF', 'Print it wherever customers look'].map((i) => (
                <li key={i} className="flex gap-2"><span className="text-champagne">✓</span>{i}</li>
              ))}
            </ul>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Button size="lg" loading={busy} onClick={startTrial}>Start free trial</Button>
              <Button variant="secondary" size="lg" onClick={() => navigate('/app')}>Later</Button>
            </div>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
