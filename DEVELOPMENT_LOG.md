# Development log

## 27 December 2026 — build run 1

**Brief:** Vicky's TapGrow brief (pasted 10:54 IST), one product at ₹999/month with a 7-day trial, one QR + page + dashboard + subscription per business, one physical card, super admin, build-test-fix loop.

**Payment change (10:55–10:58 IST):** Razorpay replaced with UPI to his Google Pay account. Then, at 10:58, the UPI ID `vicky876@fam` was supplied with two extra requirements: every payment record must show the UPI ID it was collected to, and every receipt must state it. Both are in: `payments.upi_vpa`, `payment_intents.upi_vpa`, and the receipt row "Paid to (UPI ID)".

### Phase order as built

| Phase | What was built | State |
| --- | --- | --- |
| 1 | Project, design system, public site, auth | Done, tested |
| 2 | Business onboarding, multi-business, memberships | Done, tested |
| 3 | QR engine: unique code, dynamic resolution, PNG/SVG/PDF | Done, tested |
| 4 | Public landing pages, click tracking | Done, tested |
| 5 | Dashboard, analytics from events | Done, tested |
| 6 | Subscription: trial, UPI intent, reference, admin verification, receipts | Done, tested at API and browser level; not tested against a live UPI app |
| 7 | Physical card order, artwork, production export, fulfilment statuses | Done, tested |
| 8 | Super admin | Done, tested |
| 9 | Security: tenant guards, RLS policies, validation, rate limits, headers, audit log | Done; RLS unexecuted |
| 10 | End-to-end run, readiness report | Done |

### Decisions worth knowing

- **Dual-mode data layer.** SQLite for a runnable product and fast tests; Postgres/Supabase migration written for production. Same SQL shape (`?` placeholders rewritten for `pg`), ISO timestamps as text, money as integer paise.
- **Payments are an interface.** `PaymentProvider` with `UpiProvider` (implemented) and `RazorpayProvider` (stub that throws). Subscription, invoice and notification code never mentions a provider.
- **The UPI ID is read per request**: `platform_settings.upi_vpa` (editable in Admin → Settings) then `process.env.UPI_VPA`. Changing it needs no rebuild and no code change. Each payment keeps the ID it was actually paid to.
- **No client-side payment state.** A business submits a reference; only an administrator verifying it (or recording a manual payment) opens a paid month.
- **Analytics never estimated.** Every figure is `COUNT(*)` over `scan_events` / `click_events` for that business. The three demo businesses are flagged `is_demo` and labelled as samples on the public demo page.
- **QR is permanent by construction.** The code is a random 11-character identifier stored once; destinations change, the code never does.

### Bugs found and fixed during the loop

1. Entitlement middleware threw a plain `Error`, so an expired trial returned 500 instead of 403 `subscription_required`. Fixed with a typed `AppError`.
2. `Field` labels were not associated with inputs (no `id`), so every form was unlabelled for screen readers and for automated tests. Fixed by generating an id and cloning it onto the control.
3. Onboarding left the user on the trial step after the trial had started. Now navigates to the dashboard.
4. Binary downloads (PNG/SVG/PDF) were unreadable in tests until the response was buffered; that was a test-harness gap, not a product bug, but it hid a real risk of shipping broken downloads.

### Time spent

One autonomous run: environment inspection, schema, API, services, UI, tests, docs. No deployment, no purchase, no account created in the owner's name.

## Section 2-3 build: premium landing page, private feedback, Google-review compliance

- Landing page rebuilt: cover image, logo, category, address with a Maps link (explicit link wins, otherwise derived from the address), quick actions for review / WhatsApp / call, other links, collapsible opening hours with an open-or-closed badge in IST, share button, and a private feedback form.
- Opening hours are edited per weekday in the business form (24-hour times, closed toggle) and validated server-side.
- Private feedback: `POST /api/public/feedback` (rate limited), owner list, status change and replies, plus an admin list. Feedback never touches the Google review flow: the review button is a plain outbound link, stars are never preselected, and nothing asks for a review first.
- Storage sits behind an interface: `services/storage/{provider,local,supabase}.ts`. The local disk provider is what runs today; the Supabase adapter is written but has never been executed (no project or keys). `GET /api/uploads/config` and the public page payload report which backend is live, and the dashboard shows the ephemeral-disk warning when `STORAGE_EPHEMERAL` is set.
- New migration `db/migrations/sqlite/0005_profile_and_feedback.sql`: cover image, opening hours and Maps URL on businesses; `feedback` and `feedback_replies` tables.
- Dashboard gains a Feedback page; the admin gains a Feedback page with status changes.

## Section 4: referral and reward programme (backend and dashboard page, not yet deployed)

- Every business gets a code (`TG` plus six characters) and a share link `/register?ref=CODE`. The code is created the first time the Referrals page is opened.
- A new business that signs up through the link records a referral. An unknown code is ignored, a business cannot refer itself, and one business can be referred only once.
- The reward is one month of account credit, created only when the referred business's first payment is verified by an admin. Nothing is paid in cash and no reward is linked to a Google review in any way.
- The owner can apply a credit, which extends the current paid period, or the trial if the business is still trialing.
- Dashboard page `/app/referrals` shows the code, the share link, invited businesses and credits. The register page captures `?ref=` and onboarding passes it to business creation.
- New migration `db/migrations/sqlite/0006_referrals.sql`.

## Storage moved to Supabase (live), and what is still on the free disk

- The Render service now carries SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_STORAGE_BUCKET=business-logos, STORAGE_BACKEND=supabase and STORAGE_EPHEMERAL=false. Keys live only in the Render environment; nothing is in the repo or the client bundle.
- Verified on the deployed site: /api/uploads/config reports backend "supabase", ephemeral false, supabaseConfigured true; a logo and a cover image uploaded from a phone-sized browser session are stored as Supabase object URLs, both return 200, and both still return 200 after the service was restarted.
- Known limitation, and it matters: the SQLite database file still lives on Render's free disk, which is wiped on every restart. After a restart the demo seed comes back but accounts and businesses created before it are gone. Images survive in Supabase; the rows pointing at them do not. Moving the database to Supabase Postgres is the next step.

## Section 6: admin controls for referrals

- Admin Referrals page with two lists: rewards waiting for approval, and referrals with verify and flag actions, plus a per-business on/off switch.
- A reward credit is now created as pending and can only be applied after an admin approves it. Approving, rejecting, verifying and flagging are all written to the audit log with the acting admin.
- Fraud guard: a referral is ignored when the code belongs to the same owner (same account email) or when the referrer has the programme switched off.
- Migration 0008 adds referrals_enabled on businesses, verified_at and flagged_reason on referrals, and status, approved_at and approved_by on reward_credits.
- Business complaints are covered by the existing admin Feedback page (private feedback from public pages) and the Support tickets page; both were already in place.

## Section 7: security pass

- Ownership is enforced server-side: every business-scoped route goes through requireBusiness, and the admin surface through requireAdmin. A new test hits ten read endpoints and five write endpoints of another owner's business and asserts 403 or 404 on every one.
- Uploads are checked by magic bytes, not the declared type: PNG, JPEG and WebP only, SVG rejected, and a server-side size cap (MAX_LOGO_BYTES, 512 KB) with a test that a 600 KB file is refused.
- Referral and reward arithmetic is server-side only: a client cannot set monthsEarned, creditsAvailable or referralMonths through the business update (the fields are not in the accepted schema), and a credit an admin has not approved cannot be applied. Both are tested.
- The client bundle contains no secret: the built assets were searched for service_role, SUPABASE_SERVICE_ROLE_KEY, sb_secret, the Supabase URL, the project ref and JWT prefixes, with no matches. The service-role key is read only on the server, for storage and the database snapshot.
- Row Level Security: policies exist in db/migrations/postgres/0009_rls.sql, but they are NOT applied and protect nothing today. The live service runs SQLite, and even on Postgres the app would connect as the owner, which bypasses RLS. The honest status is server-side ownership checks only; RLS becomes real only after the async data layer rewrite puts the app on Postgres as a non-owner role.

## Durable SQLite (the stopgap that replaced the Postgres cutover)

- The live database file is snapshotted to the Supabase bucket every 15 seconds (DB_SYNC_SECONDS) and on shutdown, and restored at boot only when the stored copy is newer than the file on disk. Uploads go to a temporary key, then a fresh versioned key, and the meta pointer moves last, so a half-written database can never be the one a boot downloads. If the stored copy is missing or unreadable, boot logs it and starts from the seed.
- Proven on the deployed site: an account and business created on the live service survived a restart, with the dashboard and public page both loading afterwards, and the boot log recording the restored snapshot.
- Honest limitation: an abrupt crash can lose up to the last fifteen seconds of writes.
- Planned next step, and the real fix: rewrite the data layer to async so the app can run on Supabase Postgres with the RLS policies applied. The Postgres adapter is currently a stub that throws.

## 27 December 2026 - Android packaging

**Brief:** package the finished TapGrow web app as an installable Android APK with Capacitor.
App name TapGrow, application ID com.tapgrow.app, icon and splash, back button and keyboard
handling, working file picker, no secrets in the app. Razorpay stays out; UPI is the payment flow.

### Decisions

- **The app loads the live site** (`server.url` = https://tapgrow.onrender.com) rather than a
  bundled copy of `web/dist`. TapGrow serves the SPA and `/api` from one origin with
  `SameSite=Lax` cookies, an `Origin` check on state-changing requests and `connect-src 'self'`.
  A bundled build would run at `https://localhost` and turn every API call cross-origin, so the
  cookie would not be sent and the server would answer 403. Keeping the real origin means no
  change to the server's security model, and web changes ship without a new APK.
- **Capacitor 7.6.11**, not 8: Capacitor 8 requires Node 24 and this toolchain is Node 22.
- **Release APK signed with a generated keystore** kept out of git, so the app is not debuggable.
- Capacitor packages are devDependencies: the web app never imports them, so the server image
  does not need them.

### What was added

`capacitor.config.ts`, `android/` (Capacitor 7 project), `docs/ANDROID.md`, npm scripts
`android:sync`, `android:build`, `android:open`. Icons and splash screens generated from the
brand palette (ink `#0B0B0C`, champagne `#C8A96A`) as adaptive icons for every density, and
portrait and landscape splashes for every density.

Native glue in `MainActivity.java`, four pieces: `window.open` popups handed to the system (the
public page opens WhatsApp and Google review that way and a WebView would drop them), a
`DownloadListener` using `DownloadManager` with the session cookie so QR PNG/SVG/PDF and invoice
PDFs actually download, and a back callback that walks web history then leaves the app. Capacitor
already routes other-host link clicks to the system.

No application code changed. `web/` and `server/` are untouched, and `.dockerignore` now excludes
`android/` and `assets/` so the Render image stays the same size.

### Verified

tsc clean, production build clean, 42 vitest tests pass, 14 Playwright scenarios pass (desktop
and mobile), `./gradlew assembleDebug` and `assembleRelease` both succeed, and the APK was
inspected with `aapt` and `apksigner`: com.tapgrow.app, 1.0.0, targetSdk 35, INTERNET only,
signed, no service-role key, database password or payment secret inside.

The e2e suite needs a local `.env` with `ADMIN_EMAIL`/`ADMIN_PASSWORD` (it signs in as the admin
to verify a payment); without it the payment scenario fails, which is what happened on the first
run here before the file was created.

## Android packaging (merged from the android-capacitor branch, ae9921a)

- The Android wrapper lives in android/ and touches no runtime code; the live service was re-verified after the merge (health, QR redirect, public page, sign-in).
- The release keystore is not in the repo. It is stored in the private Supabase bucket tapgrow-private at android/tapgrow-release.keystore, and the store and key passwords are in the user's vault under "TapGrow APK signing keystore - store password (key alias tapgrow)" and "... - key password (key alias tapgrow)". Build steps: docs/ANDROID_SIGNING.md.

## The database snapshot moved to a private bucket (27 Dec)

- The snapshot was being written to `business-logos`, which is a public bucket. That object is a
  full copy of the SQLite file: every email address, every password hash, every business record.
  It answered HTTP 200 to anyone who knew the URL. It now goes to `tapgrow-private`
  (`DB_SYNC_BUCKET`, created at boot if missing, and the app refuses to use a public bucket).
- Reads of the snapshot meta are cache-busted. A stale meta would point a boot at an older
  snapshot and silently roll the product back.
- The first boot after this change copies the snapshot out of the public bucket into the private
  one, restores from it, and only then deletes the public copy.
- If the restore cannot complete, uploads stop for that instance rather than replacing a good
  stored snapshot with a freshly seeded database.
- A signup now pushes a snapshot immediately instead of waiting for the fifteen-second tick.

## Sign-in: what was actually wrong, and what changed (27 Dec)

- The account was never missing. The row for the address he used existed with a well-formed scrypt
  hash; there was no restart between his signup and his failed sign-in. The password the server
  received simply did not match the stored hash, and the app gave him no way to notice: no
  confirm-password field, no show-password toggle, and no reset email (RESEND_API_KEY is unset, so
  reset mail only queues in email_outbox).
- Signup now asks for the password twice, both password fields have a Show/Hide toggle, and both
  forms carry autocapitalize="none", autocorrect="off" and spellcheck="false" so an Android
  keyboard cannot quietly change what was typed.
- Passwords are trimmed at signup, and sign-in tries the trimmed form before the exact text, so a
  stray space from a keyboard neither gets stored nor locks an older account out.
- A successful sign-in now pushes a database snapshot immediately, so a restart cannot drop the
  session row before the next sync.
- Tests cover the case his real life hit: sign up, throw the session away, sign in again; a wrong
  password still returns 401; the email is matched whatever case it is typed in.

## Email: what works today (27 Dec)

- With no verified domain, Resend's shared sender only delivers to the account owner's own address.
  A reset or receipt to any other address fails with 403. Mail failures are written to the
  email_outbox row with the provider's error, so a failure is visible instead of silent.
- Until a Resend key is present, a password reset cannot reach the user by email: an admin reset is
  the only route. Do not build a reset that silently does nothing.

## Build identity, and not signing the user out on a cold start (27 Dec)

- The login, register and reset pages and Settings now print the build: "Android app 1.0.1 (2) ·
  web 190371d". The native half comes from Capacitor's App plugin, the web half from
  RENDER_GIT_COMMIT, which Render sets on every deploy. "Which build are you on" is now a
  question the app answers itself.
- `/api/auth/me` failing is no longer treated as "signed out". Only a 401 means the session is
  gone. A 502 or a network failure is the free instance waking up, and the app now waits through
  the boot window (about 45 seconds of retries) instead of showing the sign-in screen. Before
  this, a cold start logged the user out of the interface even though the cookie was fine.
