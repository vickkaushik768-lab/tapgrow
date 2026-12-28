import React, { useEffect, useMemo, useState } from 'react';

/**
 * The customer's ticket: one code, its own QR, and a clock that keeps running.
 *
 * It is deliberately not a form result. A code on a receipt-looking card is something a person
 * keeps, shows at a counter and comes back to; the same code in a green success box is something
 * they screenshot and forget. The countdown is live rather than a printed date because "expires
 * Friday" is a fact a customer has to do arithmetic on, and "2 days 4 hours" is one they can act on.
 */

export interface Ticket {
  code: string;
  percent: number;
  issuedAt: string | null;
  expiresAt: string | null;
  redeemedAt: string | null;
  state: 'valid' | 'used' | 'expired';
}

function remaining(expiresAt: string | null): { text: string; done: boolean } {
  if (!expiresAt) return { text: '', done: false };
  const left = Date.parse(expiresAt) - Date.now();
  if (!Number.isFinite(left)) return { text: '', done: false };
  if (left <= 0) return { text: 'Expired', done: true };
  const seconds = Math.floor(left / 1000);
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  const text = days > 0
    ? `${days}d ${hours}h ${minutes}m ${String(secs).padStart(2, '0')}s`
    : `${hours}h ${minutes}m ${String(secs).padStart(2, '0')}s`;
  return { text, done: false };
}

function when(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  return date.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
  });
}

export function TicketCard({
  slug, businessName, ticket, offerLine, onUseDifferentNumber,
}: {
  slug: string;
  businessName: string;
  ticket: Ticket;
  offerLine: string;
  onUseDifferentNumber: () => void;
}) {
  const [qr, setQr] = useState<string | null>(null);
  const [qrFailed, setQrFailed] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [state, setState] = useState(ticket.state);

  // A ticket that runs out while it is on screen must say so without a reload.
  useEffect(() => {
    if (state !== 'valid') return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [state]);

  useEffect(() => {
    if (state !== 'valid') return;
    if (ticket.expiresAt && Date.parse(ticket.expiresAt) <= now) setState('expired');
  }, [now, state, ticket.expiresAt]);

  useEffect(() => {
    let alive = true;
    fetch(`/api/public/ticket/qr?slug=${encodeURIComponent(slug)}&code=${encodeURIComponent(ticket.code)}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((body: { dataUrl: string }) => alive && setQr(body.dataUrl))
      .catch(() => alive && setQrFailed(true));
    return () => {
      alive = false;
    };
  }, [slug, ticket.code]);

  const clock = useMemo(() => remaining(ticket.expiresAt), [ticket.expiresAt, now]);

  return (
    <div className="pp-ticket-wrap">
      <section className={`pp-ticket pp-ticket--${state}`} aria-label="Your ticket">
        <header className="pp-ticket__head">
          <span className="pp-ticket__brand">{businessName}</span>
          <span className="pp-ticket__state">
            {state === 'valid' ? 'Valid' : state === 'used' ? 'Used' : 'Expired'}
          </span>
        </header>

        <p className="pp-ticket__offer">
          <b>{ticket.percent}%</b> {offerLine}
        </p>

        <div className="pp-ticket__body">
          <div className="pp-ticket__code">
            <span className="pp-ticket__code-label">Your code</span>
            <b>{ticket.code}</b>
            {/* The instruction is only true while the ticket is: a dead ticket must not send
                someone to the counter with it. */}
            <span className="pp-ticket__code-hint">
              {state === 'valid' ? 'Show this at the counter' : state === 'used' ? 'Already used' : 'Expired, not usable'}
            </span>
          </div>
          {/* A dead ticket shows a dead square. The server refuses a used or expired code either
              way, but a scannable picture of a dead code is an invitation to try. */}
          {state === 'valid' ? (
            <div className="pp-ticket__qr">
              {qr ? <img src={qr} alt={`QR code for ${ticket.code}`} /> : null}
              {!qr && !qrFailed ? <span className="pp-ticket__qr-wait" aria-hidden="true" /> : null}
              {qrFailed ? <span className="pp-ticket__qr-fail">QR unavailable</span> : null}
            </div>
          ) : (
            <div className="pp-ticket__qr pp-ticket__qr--dead" aria-hidden="true">
              <span>{state === 'used' ? 'USED' : 'EXPIRED'}</span>
            </div>
          )}
        </div>

        <footer className="pp-ticket__foot">
          {state === 'valid' ? (
            <p className="pp-ticket__clock">
              Expires in <b>{clock.text}</b>
            </p>
          ) : null}
          {state === 'used' ? (
            <p className="pp-ticket__clock">Used on {when(ticket.redeemedAt)}</p>
          ) : null}
          {state === 'expired' ? (
            <p className="pp-ticket__clock">
              Expired {when(ticket.expiresAt)}. Ask {businessName} for a new one.
            </p>
          ) : null}
          <p className="pp-ticket__fine">This code belongs to your number and works once.</p>
        </footer>
      </section>

      <button type="button" className="pp-out" onClick={onUseDifferentNumber}>
        Not you? Use a different number
      </button>
    </div>
  );
}
