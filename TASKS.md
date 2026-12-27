# Tasks

## Done

- [x] Schema for the tables in the brief, plus `payment_intents`, `auth_tokens`, `sessions`, `support_ticket_replies`, `email_outbox`, `schema_migrations`
- [x] Design system (deep black, warm white, champagne, serif display) across public site, dashboard, admin, customer pages
- [x] Public website: home, how it works, features, pricing, contact, login, register, privacy, terms, refund
- [x] Auth: register, login, logout, password reset, email verification, session revocation
- [x] Onboarding: profile, category, logo upload (PNG/JPEG/WebP, sniffed bytes), validated links
- [x] QR engine: unique unguessable code, dynamic resolution, scan events, PNG/SVG/A6 print PDF
- [x] Landing pages per business, category-aware, click tracking, unpublished/suspended handling
- [x] Dashboard: overview, My QR, My Digital Page, Business Details, Analytics, Subscription, Physical Card, Settings, Help
- [x] Analytics: daily/weekly/monthly, devices, destinations, busy hours, real events only
- [x] Subscription: 7-day trial per business, expiry, locking, UPI intent, reference submission, admin verification, receipts with UPI ID
- [x] Physical card: order, statuses, supplier, tracking, artwork PDF, production JSON export
- [x] Super admin: stats, businesses, suspend/reinstate, record payment, payments verify/reject, orders, suppliers, users, tickets, audit logs, settings
- [x] Tenant isolation: API guards + RLS policies
- [x] Tests: 31 unit/API, 10 browser (desktop + mobile)
- [x] Docs: setup, UPI, deployment, security audit, readiness, launch steps

## Not implemented (and why)

- [ ] Razorpay adapter — a stub that throws, by the owner's instruction to use UPI
- [ ] Live email delivery — needs `RESEND_API_KEY`
- [ ] Supabase Auth / Storage path — needs a Supabase project; local auth is the working default
- [ ] Self-service data export / account deletion — support-mediated for now; the policy page says so
- [ ] Automated database backups — a deployment step, not app code
- [ ] Per-business staff invitations (memberships support `staff`, no invite UI yet)
- [ ] Real manufacturer integration — production export is a JSON file and a PDF to send to a printer
- [ ] Notification emails (only in-app notifications exist)

## Blocked on the owner

- [ ] Live UPI test payment (₹1) to confirm the QR opens Google Pay with the right VPA, amount and note
- [ ] Supabase project URL + keys, to run the Postgres migration and the RLS policies for real
- [ ] Resend API key and a verified sending domain
- [ ] Legal review of privacy, terms and refund pages
- [ ] GST / invoice details (GSTIN, registered address) if receipts must be tax invoices

## In progress

- Section 4: referral and reward programme, kept fully separate from reviews.
- Sections 5-8: dashboard analytics additions, admin additions, DB and security pass, testing and docs.

## Done

- Sections 1-3: brief build, live deploy, logo picker root cause fix, premium landing page, opening hours and Maps link, private feedback with owner and admin views, storage interface with local and Supabase adapters.
