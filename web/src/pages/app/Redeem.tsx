import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../../lib/api';

/**
 * The counter screen.
 *
 * Built for the person holding the phone with a queue in front of them: the number and the name are
 * the largest things on it, the button is the only bright thing, and nothing needs two taps to
 * answer "can I give this person the discount".
 *
 * The phone number is the point. A code forwarded to a friend arrives with a number the shop can
 * compare against the phone in the customer's hand; that comparison is the shop's decision, so the
 * screen shows it rather than blocking the redemption on it.
 */

interface TicketView {
  code: string;
  state: 'valid' | 'used' | 'expired';
  percent: number;
  issuedAt: string | null;
  expiresAt: string | null;
  redeemedAt: string | null;
  business: { id: string; name: string };
  customer: { id: string; name: string; phone: string; phoneRaw: string | null };
}

function stamp(iso: string | null): string {
  if (!iso) return '';
  return new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
  });
}

function pretty(phone: string): string {
  const digits = phone.replace(/[^\d]/g, '');
  return digits.length === 12 ? `+91 ${digits.slice(2, 7)} ${digits.slice(7)}` : phone;
}

export default function RedeemPage() {
  const [params, setParams] = useSearchParams();
  const [code, setCode] = useState(params.get('c') || '');
  const [typed, setTyped] = useState('');
  const [ticket, setTicket] = useState<TicketView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  const load = useCallback(async (value: string) => {
    const cleaned = value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleaned.length !== 6) {
      setError('A code is six characters.');
      setTicket(null);
      return;
    }
    setLoading(true);
    setError(null);
    setDone(false);
    try {
      const res = await api.get<{ ticket: TicketView }>(`/api/businesses/redeem?code=${encodeURIComponent(cleaned)}`);
      setTicket(res.ticket);
    } catch (err) {
      setTicket(null);
      setError(err instanceof ApiError ? err.message : 'Could not look that code up.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const fromUrl = params.get('c');
    if (fromUrl) void load(fromUrl);
  }, [params, load]);

  async function redeem() {
    if (!ticket) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ ticket: TicketView }>('/api/businesses/redeem', { code: ticket.code });
      setTicket(res.ticket);
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not redeem that code.');
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    if (!ticket) return;
    if (!window.confirm(`Give ${ticket.customer.name} a new code? The old one stops working.`)) return;
    setBusy(true);
    try {
      await api.post('/api/businesses/redeem/reset', { code: ticket.code });
      setTicket(null);
      setDone(false);
      setCode('');
      setTyped('');
      setParams({});
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not reset that code.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-xl space-y-5 px-4 py-6 sm:px-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold text-ink">Redeem a code</h1>
        <p className="text-sm text-muted">Type the six characters printed on the customer&rsquo;s ticket.</p>
      </header>

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setCode(typed);
          setParams({ c: typed.toUpperCase().replace(/[^A-Z0-9]/g, '') });
          void load(typed);
        }}
      >
        <input
          value={typed}
          onChange={(e) => setTyped(e.target.value.toUpperCase().replace(/[^A-Za-z0-9]/g, '').slice(0, 6))}
          placeholder="CODE"
          aria-label="Ticket code"
          autoCapitalize="characters"
          autoComplete="off"
          className="h-14 min-w-0 flex-1 rounded-xl border border-hairline bg-white px-4 font-mono text-2xl tracking-[0.3em] text-ink"
        />
        <button type="submit" className="h-14 rounded-xl bg-ink px-5 text-sm font-semibold text-white" disabled={loading}>
          {loading ? 'Looking' : 'Look up'}
        </button>
      </form>

      {error ? <p className="rounded-xl border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">{error}</p> : null}

      {ticket ? (
        <section
          className={`overflow-hidden rounded-2xl border-2 ${
            ticket.state === 'valid' ? 'border-success/50 bg-white' : 'border-hairline bg-[#f7f5f1]'
          }`}
        >
          <div className="flex items-center justify-between border-b border-hairline px-4 py-2">
            <span className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">{ticket.business.name}</span>
            <span
              className={`rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-[0.16em] ${
                ticket.state === 'valid' ? 'bg-success/15 text-success' : 'bg-muted/15 text-muted'
              }`}
            >
              {ticket.state === 'valid' ? 'Valid' : ticket.state === 'used' ? 'Used' : 'Expired'}
            </span>
          </div>

          <div className="px-4 py-4">
            <p className="text-xs uppercase tracking-[0.16em] text-muted">Customer</p>
            <p className="mt-1 text-2xl font-semibold text-ink">{ticket.customer.name}</p>
            {/* The number the code belongs to. Compare it with the phone in their hand. */}
            <p className="mt-1 font-mono text-3xl font-bold tracking-tight text-ink">{pretty(ticket.customer.phone)}</p>

            <div className="mt-4 flex min-w-0 items-end justify-between gap-3 rounded-xl bg-[#0B0B0C] px-4 py-3 text-white">
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-[0.18em] text-white/60">Code</p>
                {/* A dead code looks dead here too: the shop reads this across a counter. */}
                <p
                  className={`font-mono text-2xl font-bold tracking-[0.24em] ${
                    ticket.state === 'valid' ? '' : 'text-white/40 line-through'
                  }`}
                >
                  {ticket.code}
                </p>
              </div>
              <p className={`shrink-0 text-3xl font-semibold ${ticket.state === 'valid' ? '' : 'text-white/50'}`}>
                {ticket.percent}%
              </p>
            </div>

            {ticket.state === 'valid' ? (
              <button
                type="button"
                onClick={redeem}
                disabled={busy}
                className="mt-4 h-16 w-full rounded-xl bg-success text-lg font-bold uppercase tracking-[0.1em] text-white disabled:opacity-60"
              >
                {busy ? 'Redeeming' : `Redeem ${ticket.percent}%`}
              </button>
            ) : null}

            {done && ticket.state === 'used' ? (
              <p className="mt-4 rounded-xl bg-success/10 px-4 py-3 text-center text-sm font-semibold text-success">
                Redeemed at {stamp(ticket.redeemedAt)}
              </p>
            ) : null}

            {ticket.state === 'used' && !done ? (
              <p className="mt-4 rounded-xl bg-muted/10 px-4 py-3 text-center text-sm font-semibold text-muted">
                Already used at {stamp(ticket.redeemedAt)}
              </p>
            ) : null}

            {ticket.state === 'expired' ? (
              <p className="mt-4 rounded-xl bg-muted/10 px-4 py-3 text-center text-sm font-semibold text-muted">
                Expired {stamp(ticket.expiresAt)}
              </p>
            ) : null}

            <button
              type="button"
              onClick={reset}
              disabled={busy}
              className="mt-3 h-11 w-full rounded-xl border border-hairline text-xs font-semibold uppercase tracking-[0.14em] text-muted"
            >
              Give this number a new code
            </button>
          </div>
        </section>
      ) : null}

      {!ticket && !error && code ? null : null}
    </div>
  );
}
