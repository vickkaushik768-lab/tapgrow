# Production-readiness checklist

## Completed and tested

- [x] Registration, login, logout, password reset, email verification
- [x] Business creation, editing, logo upload, link validation
- [x] Unique permanent QR per business; PNG, SVG and A6 print PDF
- [x] QR resolution, scan recording, redirect to the right business
- [x] Public landing pages, published/draft/suspended behaviour
- [x] Dashboard with nine sections, all wired to real endpoints
- [x] Analytics from recorded events, per business
- [x] 7-day trial per business, expiry and locking, data preserved
- [x] UPI intent, reference submission, admin verification, receipts with the UPI ID
- [x] Card order and fulfilment statuses, artwork and production export
- [x] Super admin panel with audit log
- [x] Tenant isolation at the API layer
- [x] Security headers, CSRF origin check, rate limits, upload validation
- [x] 31 unit/API tests and 10 browser tests passing
- [x] TypeScript clean, production build clean

## Implemented but not externally verified

- [ ] UPI payment with a live Google Pay account (format is correct; no real payment made)
- [ ] Postgres/Supabase migration and RLS policies (never executed)
- [ ] Resend email delivery (outbox only)
- [ ] Supabase Storage for logos (local disk in this build)
- [ ] Custom domain + HTTPS in production (`APP_URL` drives cookie security and QR URLs)

## Not implemented

- [ ] Razorpay adapter (stub, by instruction)
- [ ] Self-service data export/deletion
- [ ] Staff invitations
- [ ] Email notifications (in-app only)
- [ ] Automated backups
- [ ] Load testing

## Blocked on credentials or people

- [ ] `UPI_VPA` is set to `vicky876@fam` in the local environment; confirm it is the account that should receive money before launch
- [ ] Supabase URL, anon key, service role key
- [ ] Resend API key and verified sending domain
- [ ] Legal review of privacy, terms, refund
- [ ] GST details if receipts must be tax invoices

## Launch decision

A single-business pilot (one cafe, one real card, one real ₹999 payment verified by hand) is reasonable now, with the caveats above. A public launch is not: it needs the Postgres path executed, the RLS proven, and one real UPI payment verified.
