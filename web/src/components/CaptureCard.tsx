import React, { useEffect, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { nationalMobile } from '../../../shared/phone';
import { Button, Checkbox, Field, Input, Select } from './ui';
import { TicketCard, type Ticket } from './TicketCard';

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

/**
 * The ticket this device is holding, by page.
 *
 * It lives in localStorage rather than in the form's state because the point of it is to survive a
 * reload: a customer who leaves a number and comes back must see their ticket, not an empty form
 * inviting them to collect another code. It is a code, not a credential - anyone who reads it can
 * only show it at the counter, which is what it is for.
 */
function ticketKey(slug: string): string {
  return `tg.ticket.${slug}`;
}

function readTicketCode(slug: string): string | null {
  try {
    const value = localStorage.getItem(ticketKey(slug));
    return value && value.length >= 4 ? value : null;
  } catch {
    return null;
  }
}

function writeTicketCode(slug: string, code: string | null): void {
  try {
    if (code) localStorage.setItem(ticketKey(slug), code);
    else localStorage.removeItem(ticketKey(slug));
  } catch {
    /* storage is unavailable; the ticket still shows for this visit */
  }
}

export interface CardOffer {
  percent: number;
  headline: string;
  note: string;
}

export function CaptureCard({
  slug, businessName, scanId, offer = null, offerLine = 'off your next order',
}: {
  slug: string;
  businessName: string;
  scanId: string | null;
  /** The owner's discount for leaving a number, or null when they have it switched off. */
  offer?: CardOffer | null;
  /** What the discount applies to, in the words this kind of business uses: an order, a visit. */
  offerLine?: string;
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
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [ticketChecked, setTicketChecked] = useState(false);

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

  // A returning visitor sees their ticket, not the form. The code is read from this device only;
  // the server answers with the ticket's state and nothing about the person holding it.
  useEffect(() => {
    const code = readTicketCode(slug);
    if (!code) {
      setTicketChecked(true);
      return;
    }
    let alive = true;
    fetch(`/api/public/ticket?slug=${encodeURIComponent(slug)}&code=${encodeURIComponent(code)}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((body: { ticket: Ticket }) => {
        if (!alive) return;
        setTicket(body.ticket);
        setTicketChecked(true);
      })
      .catch(() => {
        if (!alive) return;
        // The server does not know that code any more: forget it and let the form open.
        writeTicketCode(slug, null);
        setTicketChecked(true);
      });
    return () => {
      alive = false;
    };
  }, [slug]);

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
      const res = await api.post<{ message: string; offer?: Ticket | null }>('/api/public/customers', {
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
      if (res.offer?.code) {
        writeTicketCode(slug, res.offer.code);
        setTicket(res.offer as Ticket);
      }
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

  // The ticket is the whole card once this device holds one: no form, no "thank you", no offer
  // headline asking them to collect what they already have.
  if (ticket) {
    return (
      <div className="pp-capture-wrap">
        <TicketCard
          slug={slug}
          businessName={businessName}
          ticket={ticket}
          offerLine={offerLine}
          onUseDifferentNumber={() => {
            writeTicketCode(slug, null);
            setTicket(null);
            setSavedOffer(null);
            setMode('closed');
          }}
        />
        <button
          type="button"
          onClick={() => {
            setError(null);
            setMode('remove');
          }}
          className="pp-out"
        >
          Already on this list and want out? Ask to be removed
        </button>
      </div>
    );
  }

  if (mode === 'saved') {
    return (
      <div className="pp-capture">
        <div>
          <p className="pp-capture__title">Thank you.</p>
          <p className="pp-capture__sub">{savedMessage}</p>
          {savedOffer?.code ? (
            <div className="pp-code">
              <p>Your code · {savedOffer.percent}% off</p>
              <b>{savedOffer.code}</b>
              <span>Show it at {businessName}. It is yours alone.</span>
            </div>
          ) : null}
          <p className="pp-fine" style={{ textAlign: 'left' }}>
            If you ticked a box, {businessName} can message you about offers. You can ask them to remove your details at any time.
          </p>
          <button
            type="button"
            onClick={() => {
              setRemovePhone(phone);
              setError(null);
              setMode('remove');
            }}
            className="pp-out"
            style={{ textAlign: 'left' }}
          >
            Ask {businessName} to remove my details
          </button>
        </div>
      </div>
    );
  }

  if (mode === 'remove' || mode === 'removed') {
    return (
      <div className="pp-capture">
        <div>
          {mode === 'removed' ? (
            <>
              <p className="pp-capture__title">Done.</p>
              <p className="pp-capture__sub">{removedMessage}</p>
              <p className="pp-fine" style={{ textAlign: 'left' }}>Nothing else is needed from you.</p>
            </>
          ) : (
            <form onSubmit={withdraw} className="space-y-3">
              <p className="pp-capture__title">Stop offers from {businessName}</p>
              <p className="pp-capture__sub">
                {policy?.withdrawal.notice || 'This stops every offer message from this business, on every channel.'}
              </p>
              {error ? <p className="text-xs text-danger">{error}</p> : null}
              <div className="pp-field">
                <label htmlFor="pp-remove">Mobile number</label>
                <input
                  id="pp-remove"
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
              <button type="submit" className="pp-btn pp-btn--quiet" disabled={busy}>
                {busy ? <span className="pp-spinner" aria-hidden="true" /> : null}
                {busy ? 'Sending' : 'Ask to be removed'}
              </button>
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
    <div className="pp-capture-wrap">
      <section
        className={`pp-capture${offer ? ' pp-capture--offer' : ''}`}
        aria-label={`Get offers from ${businessName}`}
      >
      <div>
        <button
          type="button"
          onClick={() => (mode === 'form' ? setMode('closed') : openForm())}
          className="pp-capture__toggle"
          aria-expanded={mode === 'form'}
        >
          <span style={{ flex: 1 }}>
            {offer ? (
              <span className="pp-coupon__head">
                <span className="pp-coupon__pct">
                  {offer.percent}
                  <span>%</span>
                </span>
                <span className="pp-coupon__say">
                  {/* The big number says the percent, and the line says what it applies to in this
                      kind of business's own words - an order, a visit, a membership. */}
                  <b>{offerLine}</b>
                  <p>Show your code when you come in.</p>
                </span>
              </span>
            ) : null}
            <span className="pp-capture__title">{offer ? 'Get my code' : `Get offers from ${businessName}`}</span>
            <span className="pp-capture__sub">Leave your number. Takes ten seconds.</span>
          </span>
          <span aria-hidden="true" className="pp-toggle-mark">{mode === 'form' ? '−' : '+'}</span>
        </button>

        {mode === 'form' ? (
          <form onSubmit={submit} className="animate-rise" style={{ marginTop: 12 }}>
            {policyFailed ? (
              <div className="text-sm text-danger">
                <p>The consent options could not load, so nothing can be saved yet.</p>
                <Button type="button" variant="secondary" size="sm" className="mt-3" onClick={reloadPolicy}>Try again</Button>
              </div>
            ) : !policy ? (
              <p className="text-sm text-muted">Loading…</p>
            ) : (
              <>
                <div className="space-y-1">
                  <div className="pp-field">
                    <label htmlFor="pp-name">Your name</label>
                    <input
                      id="pp-name"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      autoComplete="name"
                      required
                      maxLength={80}
                      placeholder="Name the business should use"
                    />
                  </div>
                  <div className={`pp-field${error && /10-digit|mobile/i.test(error) ? ' pp-field--error' : ''}`}>
                    <label htmlFor="pp-phone">Mobile number</label>
                    <input
                      id="pp-phone"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value.replace(/[^\d\s]/g, ''))}
                      inputMode="numeric"
                      autoComplete="tel-national"
                      required
                      maxLength={14}
                      placeholder="98765 43210"
                    />
                  </div>
                  <div className="pp-field">
                    <label htmlFor="pp-day">Birthday (optional)</label>
                    <div className="pp-two">
                      <select id="pp-day" aria-label="Birth day" value={birthDay} onChange={(e) => setBirthDay(e.target.value)}>
                        <option value="">Day</option>
                        {DAYS.map((d) => (
                          <option key={d} value={d}>{d}</option>
                        ))}
                      </select>
                      <select aria-label="Birth month" value={birthMonth} onChange={(e) => setBirthMonth(e.target.value)}>
                        <option value="">Month</option>
                        {MONTHS.map((m, i) => (
                          <option key={m} value={i + 1}>{m}</option>
                        ))}
                      </select>
                    </div>
                    {/* The privacy point of the form, so it is read at body weight rather than as a
                        grey afterthought: muted sand on the accent card measured 1.55:1. */}
                    <p className="pp-field__note">Day and month only. No year, so no age.</p>
                  </div>
                </div>

                {policy.channels.map((channel) => (
                  <label
                    key={channel.channel}
                    className={`pp-check${consent[channel.channel] ? ' pp-check--on' : ''}${busy ? ' pp-check--off' : ''}`}
                  >
                    <input
                      type="checkbox"
                      checked={consent[channel.channel]}
                      disabled={busy}
                      onChange={(e) => setConsent((c) => ({ ...c, [channel.channel]: e.target.checked }))}
                    />
                    <i aria-hidden="true" />
                    <span>{channel.text}</span>
                  </label>
                ))}
                <p className="pp-fine" style={{ textAlign: 'left' }}>{policy.notice}</p>
                {offer ? <p className="pp-fine" style={{ textAlign: 'left', marginTop: 6 }}>{offer.note}</p> : null}

                {error ? <p className="pp-field__msg" role="alert">{error}</p> : null}
                <button type="submit" className="pp-btn" disabled={busy}>
                  {busy ? <span className="pp-spinner" aria-hidden="true" /> : null}
                  {busy ? 'Saving' : offer ? 'Get my code' : 'Save my details'}
                </button>
                <p className="pp-fine">Saved for {businessName} only.</p>
              </>
            )}
          </form>
        ) : null}
      </div>
      </section>

      {/* The way out is its own line on the page, not part of the form. */}
      <button
        type="button"
        onClick={() => {
          setError(null);
          setMode('remove');
        }}
        className="pp-out"
      >
        Already on this list and want out? Ask to be removed
      </button>
    </div>
  );
}
