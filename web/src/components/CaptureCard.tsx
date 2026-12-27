import React, { useEffect, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { nationalMobile } from '../../../shared/phone';
import { Button, Checkbox, Field, Input, Select } from './ui';

/**
 * The capture form on a business's public page, and the way back out of it.
 *
 * The consent wording is fetched from the server rather than written here, so the text a customer
 * reads is byte-for-byte the text stored against their consent. Both boxes start unticked and
 * nothing about the page depends on them.
 */

interface ConsentChannelCopy {
  channel: 'whatsapp' | 'sms';
  label: string;
  text: string;
}

interface ConsentPolicy {
  version: string;
  notice: string;
  channels: ConsentChannelCopy[];
  withdrawal: { version: string; notice: string };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = Array.from({ length: 31 }, (_, i) => i + 1);

type Mode = 'closed' | 'form' | 'saved' | 'remove' | 'removed';

export interface CardOffer {
  percent: number;
  headline: string;
  note: string;
}

export function CaptureCard({
  slug, businessName, scanId, offer = null,
}: {
  slug: string;
  businessName: string;
  scanId: string | null;
  /** The owner's discount for leaving a number, or null when they have it switched off. */
  offer?: CardOffer | null;
}) {
  const [policy, setPolicy] = useState<ConsentPolicy | null>(null);
  const [policyFailed, setPolicyFailed] = useState(false);
  const [mode, setMode] = useState<Mode>('closed');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [birthDay, setBirthDay] = useState('');
  const [birthMonth, setBirthMonth] = useState('');
  const [consent, setConsent] = useState<Record<'whatsapp' | 'sms', boolean>>({ whatsapp: false, sms: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string>('');
  const [savedOffer, setSavedOffer] = useState<{ code: string; percent: number } | null>(null);
  const [removePhone, setRemovePhone] = useState('');
  const [removedMessage, setRemovedMessage] = useState<string>('');

  useEffect(() => {
    let alive = true;
    api
      .get<ConsentPolicy>('/api/public/consent')
      .then((res) => alive && setPolicy(res))
      .catch(() => alive && setPolicyFailed(true));
    return () => {
      alive = false;
    };
  }, []);

  function reloadPolicy() {
    setPolicyFailed(false);
    api.get<ConsentPolicy>('/api/public/consent').then(setPolicy).catch(() => setPolicyFailed(true));
  }

  /**
   * A capture form that remembers what the last person typed is how a tick gets carried from one
   * visit to the next, and a carried tick is not consent. Every open starts from nothing, and so
   * does the form after a save.
   */
  function clearCapture() {
    setFullName('');
    setPhone('');
    setBirthDay('');
    setBirthMonth('');
    setConsent({ whatsapp: false, sms: false });
    setError(null);
  }

  function openForm() {
    clearCapture();
    setMode('form');
  }

  // Android and iOS restore a page from the back-forward cache with its form state intact, so a
  // tick from an earlier visit can reappear without the customer touching it. Reset on restore.
  useEffect(() => {
    function onShow(event: PageTransitionEvent) {
      if (!event.persisted) return;
      clearCapture();
      setMode('closed');
    }
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    // Checked here as well as with the inputs' `required`, because a WebView can submit a form
    // without running the browser's own validation. The server refuses these too; this is the
    // message the customer reads first.
    if (fullName.trim().length < 2) {
      setError('Enter a name of at least 2 characters.');
      return;
    }
    if (!nationalMobile(phone)) {
      setError('Enter a 10-digit Indian mobile number.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ message: string; offer?: { code: string; percent: number } | null }>('/api/public/customers', {
        slug,
        fullName,
        phone,
        birthDay: birthDay ? Number(birthDay) : null,
        birthMonth: birthMonth ? Number(birthMonth) : null,
        consent,
        scanId,
      });
      setSavedMessage(res.message);
      setSavedOffer(res.offer ?? null);
      setMode('saved');
      // The number stays for the removal link on the saved screen; the tick does not survive.
      setConsent({ whatsapp: false, sms: false });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save that. Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function withdraw(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ message: string }>('/api/public/customers/withdrawal', { slug, phone: removePhone });
      setRemovedMessage(res.message);
      setMode('removed');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not send that. Try again.');
    } finally {
      setBusy(false);
    }
  }

  if (mode === 'saved') {
    return (
      <div className="mt-4 px-5">
        <div className="rounded-2xl border border-success/25 bg-success/5 p-5">
          <p className="font-display text-lg">Thank you.</p>
          <p className="mt-1 text-sm text-ink/70">{savedMessage}</p>
          {savedOffer?.code ? (
            <div className="mt-4 rounded-xl border border-dashed border-[#8a6d2f]/40 bg-white px-4 py-3 text-center">
              <p className="text-[0.68rem] uppercase tracking-[0.14em] text-muted">
                Your code · {savedOffer.percent}% off
              </p>
              <p className="mt-1 font-mono text-2xl tracking-[0.22em] text-ink">{savedOffer.code}</p>
              <p className="mt-1 text-xs text-muted">
                Show it at {businessName}. It is yours alone.
              </p>
            </div>
          ) : null}
          <p className="mt-2 text-xs text-muted">
            If you ticked a box, {businessName} can message you about offers. You can ask them to remove your details at any time.
          </p>
          <button
            type="button"
            onClick={() => {
              setRemovePhone(phone);
              setError(null);
              setMode('remove');
            }}
            className="mt-3 text-xs font-medium text-ink/70 underline underline-offset-4"
          >
            Ask {businessName} to remove my details
          </button>
        </div>
      </div>
    );
  }

  if (mode === 'remove' || mode === 'removed') {
    return (
      <div className="mt-4 px-5">
        <div className="rounded-2xl border border-hairline bg-white p-5 shadow-soft">
          {mode === 'removed' ? (
            <>
              <p className="font-display text-lg">Done.</p>
              <p className="mt-1 text-sm text-ink/70">{removedMessage}</p>
              <p className="mt-2 text-xs text-muted">Nothing else is needed from you.</p>
            </>
          ) : (
            <form onSubmit={withdraw} className="space-y-3">
              <p className="text-sm font-medium">Stop offers from {businessName}</p>
              <p className="text-xs text-muted">
                {policy?.withdrawal.notice || 'This stops every offer message from this business, on every channel.'}
              </p>
              {error ? <p className="text-xs text-danger">{error}</p> : null}
              <Field label="Mobile number" required>
                <div className="flex items-stretch gap-2">
                  <span className="flex items-center rounded-xl border border-hairline bg-sand px-3 text-sm text-muted">+91</span>
                  <Input
                    value={removePhone}
                    onChange={(e) => setRemovePhone(e.target.value.replace(/[^\d\s]/g, ''))}
                    inputMode="numeric"
                    autoComplete="tel-national"
                    required
                    maxLength={14}
                    placeholder="98765 43210"
                    aria-label="Mobile number to remove"
                  />
                </div>
              </Field>
              <Button type="submit" variant="secondary" loading={busy} className="w-full">Ask to be removed</Button>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setMode('saved');
                }}
                className="w-full text-center text-xs text-muted underline underline-offset-4"
              >
                Back
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="mt-4 px-5">
      <div className="overflow-hidden rounded-2xl border border-champagne/40 bg-white shadow-soft">
        <button
          type="button"
          onClick={() => (mode === 'form' ? setMode('closed') : openForm())}
          className="flex w-full items-center gap-3 px-5 py-4 text-left"
          aria-expanded={mode === 'form'}
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-champagne/20 text-[#8a6d2f]">
            <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 12a8 8 0 1 1-3.2-6.4" />
              <path d="M4 20l1.6-4.2A8 8 0 0 1 20 12" />
              <path d="M9 9.5c0 3 2.5 5.5 5.5 5.5" />
            </svg>
          </span>
          <span className="flex-1">
            <span className="block text-[0.95rem] font-medium">
              {offer ? offer.headline : `Get offers from ${businessName}`}
            </span>
            <span className="mt-0.5 block text-xs text-muted">
              {offer ? 'New sign-ups get this. Takes ten seconds.' : 'Leave your number. Takes ten seconds.'}
            </span>
          </span>
          <span className="text-muted">{mode === 'form' ? '−' : '+'}</span>
        </button>

        {mode === 'form' ? (
          <form onSubmit={submit} className="animate-rise border-t border-hairline px-5 pb-5 pt-4">
            {policyFailed ? (
              <div className="text-sm text-danger">
                <p>The consent options could not load, so nothing can be saved yet.</p>
                <Button type="button" variant="secondary" size="sm" className="mt-3" onClick={reloadPolicy}>Try again</Button>
              </div>
            ) : !policy ? (
              <p className="text-sm text-muted">Loading…</p>
            ) : (
              <>
                <div className="space-y-3">
                  <Field label="Your name" required>
                    <Input
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      autoComplete="name"
                      required
                      maxLength={80}
                      placeholder="Name the business should use"
                    />
                  </Field>
                  <Field label="Mobile number" hint="10-digit Indian mobile number." required>
                    <div className="flex items-stretch gap-2">
                      <span className="flex items-center rounded-xl border border-hairline bg-sand px-3 text-sm text-muted">+91</span>
                      <Input
                        value={phone}
                        onChange={(e) => setPhone(e.target.value.replace(/[^\d\s]/g, ''))}
                        inputMode="numeric"
                        autoComplete="tel-national"
                        required
                        maxLength={14}
                        placeholder="98765 43210"
                        aria-label="Mobile number"
                      />
                    </div>
                  </Field>
                  <div>
                    <p className="label">Birthday (optional)</p>
                    <div className="flex gap-2">
                      <Select aria-label="Birth day" value={birthDay} onChange={(e) => setBirthDay(e.target.value)} className="flex-1">
                        <option value="">Day</option>
                        {DAYS.map((d) => (
                          <option key={d} value={d}>{d}</option>
                        ))}
                      </Select>
                      <Select aria-label="Birth month" value={birthMonth} onChange={(e) => setBirthMonth(e.target.value)} className="flex-[2]">
                        <option value="">Month</option>
                        {MONTHS.map((m, i) => (
                          <option key={m} value={i + 1}>{m}</option>
                        ))}
                      </Select>
                    </div>
                    <p className="mt-1 text-xs text-muted">Day and month only. No year, so no age.</p>
                  </div>
                </div>

                {offer ? (
                  <p className="mt-4 rounded-xl border border-champagne/50 bg-champagne/10 px-4 py-3 text-xs text-ink/75">
                    {offer.note}
                  </p>
                ) : null}

                <div className="mt-5 rounded-xl border border-hairline bg-cream/60 p-4">
                  <p className="text-xs font-medium uppercase tracking-[0.12em] text-muted">Messages</p>
                  <div className="mt-3 space-y-3">
                    {policy.channels.map((channel) => (
                      <Checkbox
                        key={channel.channel}
                        checked={consent[channel.channel]}
                        onChange={(v) => setConsent((c) => ({ ...c, [channel.channel]: v }))}
                        label={channel.text}
                      />
                    ))}
                  </div>
                  <p className="mt-3 text-xs text-muted">{policy.notice}</p>
                </div>

                {error ? <p className="mt-3 text-xs text-danger">{error}</p> : null}
                <Button type="submit" loading={busy} className="mt-4 w-full">Save my details</Button>
                <p className="mt-2 text-center text-[0.68rem] text-muted">Saved for {businessName} only.</p>
              </>
            )}
          </form>
        ) : null}
      </div>

      <button
        type="button"
        onClick={() => {
          setError(null);
          setMode('remove');
        }}
        className="mt-2 w-full text-center text-[0.68rem] text-muted underline underline-offset-4"
      >
        Already on this list and want out? Ask to be removed
      </button>
    </div>
  );
}
