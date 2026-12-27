# Security audit (self-review)

Scope: the code in this repository as built on 27 December 2026. This is a builder's review, not a third-party penetration test.

## What is in place

| Area | Implementation |
| --- | --- |
| Authentication | scrypt password hashing (64-byte key, per-user salt), server-side sessions with a 32-byte random token stored as SHA-256, HttpOnly + SameSite=Lax cookie, 30-day expiry, revocation on password change and reset |
| Session fixation | New token on every login and on password change; all other sessions revoked |
| Authorisation | `requireAuth`, `requireAdmin`, `requireBusiness` on every tenant route; role read from the database row, never from the client |
| Tenant isolation | Every business query is scoped by `business_id` after a membership check; Postgres migration adds RLS with `member_of()` and `is_admin()` |
| Input validation | Zod schemas on every write; unknown fields dropped; lengths bounded |
| URL validation | `http`/`https` only, no `javascript:`/`data:`/`file:`, no embedded credentials, no `localhost`; Google review links restricted to Google hosts |
| Open redirects | None. The only redirect is `/q/:code` → `/b/:slug`, both internal paths resolved from the database |
| File upload | PNG/JPEG/WebP only, 512 KB cap, magic-byte sniffing, random filename, SVG rejected because it can carry script, served with `X-Content-Type-Options: nosniff` |
| Payment integrity | Amounts in integer paise server-side; client cannot set status; verification is admin-only; duplicate UPI references blocked by a unique index; payment intents single-use; recorded VPA per payment |
| Webhooks | `webhook_events` table with a unique `event_id` for idempotency, ready for a gateway |
| Rate limiting | Per-IP sliding window on all `/api`, a stricter bucket on auth routes, and a public write bucket for click events |
| Security headers | CSP (self-only scripts, `frame-ancestors 'self'`), `nosniff`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS in production |
| CSRF | SameSite=Lax cookie plus an Origin check on every non-GET `/api` request |
| Privacy of scanners | No raw IP, no precise location, no identifier beyond a device category and OS family; scan id is a random UUID |
| Audit | Every privileged action (trial start, payment submit/verify/reject, suspend, order updates, settings changes) written to `audit_logs` with actor, entity and metadata |
| Secrets | Only from environment variables; never in the frontend bundle (CSP blocks inline scripts; no key is imported into `web/`) |
| Admin bootstrap | `ADMIN_EMAIL`/`ADMIN_PASSWORD` create the first admin; nothing in the UI can promote a user to admin |

## Risks that remain

1. **No live verification of the UPI flow.** A wrong VPA or a malformed intent would be discovered by a customer, not by the app. Mitigation: one real ₹1 payment before launch, and the intent fails loudly (503) when no VPA is set.
2. **Manual payment verification is a human control.** An administrator who verifies without checking the bank app can open a month for free. The audit log records who did it, which is the only defence at this scale.
3. **RLS unexecuted.** Policies are written but never run. Until they are applied and tested on a real Supabase project, tenant isolation rests on the API layer alone.
4. **In-memory rate limiting.** Resets on restart and does not span instances.
5. **No email verification enforcement.** An account can be used before confirming its address; verification is offered, not required.
6. **SQLite default.** File-based, single-node, no encryption at rest. Fine for a pilot, not for a public launch at scale.
7. **Password reset tokens** are 32 random bytes, hashed at rest, single use, one hour. There is no rate limit per account beyond the per-IP auth bucket.
8. **No 2FA** for business owners or admins.
9. **Logos are stored as files on disk.** In Postgres/Supabase mode the intended target is a Storage bucket; that path is documented but not exercised.
10. **Legal pages are drafts** and must not be presented as final.

## Before a public launch

- Run the Postgres migration and RLS tests on a real project; try to read another tenant's rows as a logged-in user and confirm you cannot.
- Make one real UPI payment and verify the recorded reference and VPA.
- Move rate limiting to a shared store.
- Rotate the admin password after first login; require email verification for admin accounts at minimum.
- Add automated backups and a restore test.
- Get the three legal pages reviewed by a lawyer.
