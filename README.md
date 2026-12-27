# TapGrow

QR-based business engagement SaaS for India. One product, one price:

**One business = one QR + one landing page + one private dashboard + one ₹999/month subscription + one 7-day trial + one standard physical card.**

Built to the brief Vicky pasted on 27 December 2026, with payments changed from Razorpay to **UPI into his Google Pay account** on his instruction.

---

## What actually works right now

Run it locally and every flow below is real: real database rows, real QR codes, real counted events.

| Flow | Status |
| --- | --- |
| Public site (home, how it works, features, pricing, contact, legal drafts) | Working |
| Register / login / logout / password reset / email verification | Working (local auth) |
| Guided onboarding, business profile, logo upload, validated links | Working |
| One permanent QR per business, PNG / SVG / print-ready PDF | Working |
| Public landing page per business, category-aware, mobile-first | Working |
| QR resolution, privacy-safe scan events, click events | Working |
| Dashboard: overview, QR, page editor, details, analytics, subscription, card, settings, support | Working |
| Analytics from recorded events only (no fabricated numbers) | Working |
| 7-day trial per business, expiry, locking, data preserved | Working |
| UPI payment intent + QR + note, reference submission, admin verification, receipts stating the UPI ID | Working end to end (not yet tested against a live bank app) |
| Physical card order + fulfilment workflow + production export + artwork PDF | Working |
| Super admin: businesses, payments, orders, suppliers, users, tickets, audit log, settings | Working |
| Multi-business accounts with separate trials, subscriptions, QR, analytics | Working |
| Tenant isolation enforced in the API and in the Postgres RLS policies | Working (API tested; RLS unexecuted) |
| Customer capture on the public page: name, Indian mobile, optional birthday, per-channel consent with stored wording and version | Working (no OTP; see `docs/CUSTOMER_CAPTURE.md`) |
| Admin customers list, filters and CSV export, with every export audited | Working |
| Owner customer list scoped to their own business, with removal requests | Working |
| Menu photos: owner uploads, orders, removes; public page shows them as tappable images | Working (on-device WebView check pending) |

## What is not verified, because a credential or a server is missing

- **Supabase / Postgres**: the Postgres migration with RLS is written but **has never been executed**. Local mode runs on SQLite. See `docs/SUPABASE_SETUP.md`.
- **Resend email**: without `RESEND_API_KEY`, mail is written to `email_outbox` and printed to the log. Verification and reset links work (they are read from the outbox in tests), but nothing is actually emailed.
- **UPI**: the intent is a real `upi://pay?...` deep link plus QR with `pa`, `pn`, `am`, `cu`, `tn`, `tr`. It has not been scanned with Google Pay against a live VPA, so treat the payment QR as implemented-but-unverified until one real ₹1 test payment is made and checked.
- **Razorpay**: a documented stub that throws `not_configured`. Not implemented, by instruction.
- **Legal pages**: drafts. Not reviewed by a lawyer. Not legal advice.

## Stack

React 18 + TypeScript + Vite + Tailwind, Express + TypeScript, SQLite (default) or Postgres, `qrcode` for QR, `pdf-lib` for print artwork and receipts, Recharts for charts, Vitest + Supertest for API tests, Playwright for browser tests.

Deviations from the brief, and why:

- **shadcn/ui → hand-built primitives** in `web/src/components/ui.tsx` using the same Tailwind design tokens. shadcn's CLI copies files per component and adds a dependency tree; the primitives here are the same shape (Button, Card, Input, Field, Badge, Modal, Toast, Tabs) with the deep-black / warm-white / champagne system.
- **Supabase Auth → built-in auth in local mode.** Supabase mode is implemented in the data layer and documented, but there was no project to test against, so the default path is one that actually runs.
- **Razorpay → UPI**, per the owner's instruction on 27 Dec.

## Live demo

**https://tapgrow.onrender.com** — free Render web service, Docker runtime, no card, no Supabase.
It runs the SQLite path, so it re-seeds on every restart: the three demo businesses (Royal Cafe,
Sharma Salon, City Dental Clinic) come back, and anything created on it is lost when the free
instance sleeps and wakes. That is fine for testing and not fine for real customer data.

Source: https://github.com/vickkaushik768-lab/tapgrow (public; the deploy source for the demo).

## Run it

```bash
npm install
cp .env.example .env          # fill in UPI_VPA, ADMIN_EMAIL, ADMIN_PASSWORD, SESSION_SECRET
npm run build                 # builds web + server
npm run migrate               # apply SQLite migrations
npm start                     # http://localhost:8787
```

Development:

```bash
npm run dev:server            # API on :8787
npm run dev:web               # Vite on :5173, proxying /api
```

Tests:

```bash
npm test                      # 31 unit + API tests
npm run test:e2e              # 10 Playwright tests (desktop + mobile)
```

## Layout

```
server/src/         API, auth, tenant guards, services (qr, subscription, payments, analytics)
db/migrations/      sqlite/ (executed) and postgres/ (Supabase, with RLS, not executed)
web/src/            React app: public site, dashboard, admin
tests/              unit, api, e2e
docs/               setup, payments, deployment, security, readiness
```

## The business rule, enforced in code

- `qr_codes.business_id` is `UNIQUE`: one active QR per business, ever.
- `subscriptions.business_id` is `UNIQUE`: one subscription record per business.
- `payments` are written only by the server; a business can submit a reference but never mark itself paid.
- `memberships` gates every `/api/businesses/:id/*` route; a non-member gets 403, not someone else's data.
- A trial can be started once per business (`trial_started_at` is checked before it is set).

## Honest cost of ownership

- SQLite + in-memory rate limiting is single-node. Moving to Postgres + a shared limiter is the first scaling step.
- No automated backups yet (SQLite file copy or Supabase PITR).
- Admin bootstrap is an environment variable; rotate it after first login.
