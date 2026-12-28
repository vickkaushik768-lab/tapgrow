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

## 27 December 2026 — customer capture on the public page (branch `feature/customer-capture`)

**Scope:** step 1 of the managed-platform work, done on the existing app without touching the live
service. A customer can leave a name, mobile number and optional birthday on a business's page, with
per-channel marketing consent, and the admin can see and export the list.

### What was added

| Piece | Where |
| --- | --- |
| `customers`, `customer_consents` | `db/migrations/sqlite/0009_customers.sql` (applied), `postgres/0010_customers.sql` (written, not executed) |
| Consent wording, version and hash | `server/src/services/consent.ts` |
| Capture, normalisation, eligibility, list, stats, CSV, throttle | `server/src/services/customers.ts` |
| `GET /api/public/consent`, `POST /api/public/customers` | `server/src/routes/public.ts` |
| `GET /api/admin/customers`, `/customers/stats`, `/customers.csv` | `server/src/routes/admin.ts` |
| Capture card | `web/src/components/CaptureCard.tsx`, rendered by `BusinessPage.tsx` |
| Admin screen and nav item | `web/src/pages/admin/AdminCustomers.tsx`, `App.tsx`, `Layout.tsx` |
| Tests | `tests/api/customers.test.ts` |

### Decisions worth knowing

- **A captured number is not marketing-eligible.** Eligibility is derived from a ticked box, per
  channel, and nothing else. Both boxes are unticked by default.
- **Consent is evidence, not a flag.** Each row keeps the exact wording, its version, a SHA-256 of
  the text, the source, a hashed IP and a timestamp. Wording changes bump the version; old rows
  keep their own copy.
- **Birthday is day and month only.** No year, so no age is collected and no fake year is invented.
  The form uses two selects rather than a date picker for the same reason.
- **Unticking is not withdrawal.** A later visit can add a channel and never remove one; withdrawal
  is the explicit act that arrives with STOP handling. A number on the do-not-message list is never
  re-subscribed by a fresh tick.
- **The sample page collects nothing.** The card is hidden and the API refuses captures for demo
  businesses, so no real number lands in demo data.
- **OTP is not built and is not faked.** `CAPTURE_REQUIRE_OTP` defaults to false; turning it on
  refuses captures with a clear error instead of accepting an unverified number silently.
- **Snapshot on write.** Every capture pushes the database snapshot immediately, because a customer
  list is the one thing that must not be lost while the data still lives in SQLite.
- **Read-only admin.** The admin screen cannot grant or withdraw consent, because an admin typing a
  tick is not evidence that a customer agreed.
- **One stat fix.** Single digits in the serif display face read as a bare stroke, so the counts on
  the new screen render in the sans face with tabular numerals.

### Review pass 1: five must-fix items and six follow-ups

An independent review rejected the first cut. Everything below is fixed in the same branch, and each
item has a test that fails on the earlier code.

| Finding | Fix |
| --- | --- |
| A stranger could rename an existing customer and add a birthday | A capture can now only add consent. Name is written only when the stored one is empty; birthday is never touched on an existing row |
| The thank-you promised a removal path that did not exist | Built: `POST /api/public/customers/withdrawal`, `customer_withdrawals`, immediate stop, admin "Add back" with a note and an audit row |
| The endpoint leaked list membership through its status and message | One 201 and one message for every accepted capture, and one 202 for every withdrawal, known number or not |
| Throttling on the number alone let one person lock another out | Keyed on business plus number, with a separate generous per-caller bucket because a queue of customers shares a shop's wifi |
| Customer row and evidence rows were not atomic | `Db.transaction()` added; a capture writes both inside it. A test forces the second evidence insert to fail and asserts nothing survives |

Also: CSV cells starting with `= + - @` are neutralised and phone numbers are forced to text; a
unique-violation race re-reads the winner's row instead of returning 500; the export carries
per-channel state, timestamp, version, wording and hash; declined consent is recorded on every visit;
the optional notice is stored with each evidence row and folded into the hash; the admin list is paged
with a real total; the fifteen-second timer goes through the same coalesced snapshot path; and the
click-event route sanitises its scan id the same way capture does, so the Postgres UUID column cannot
be broken by a stray query parameter.

### Menu photo viewer: thumb first, and usable without a pointer

Swiping turns the page, with a vertical drag left as a scroll so a tall card stays readable. Previous
and Next remain, the arrow keys do the same, Escape closes, and focus moves into the viewer, is kept
inside it and returns to the thumbnail on close. The viewer renders in a portal on document.body and
locks the page behind it. Verified in a browser at 390x844: swipe left reaches 2 of 2, swipe right
returns, a vertical drag changes nothing, Tab never leaves the dialog, Escape closes, and focus comes
back to the thumbnail.

### The capture offer: a reason to leave a number

| Question | Decision |
| --- | --- |
| Where does the offer live? | On the business (`capture_offer_enabled`, `capture_offer_percent`), set from its own endpoint so the percent is validated rather than passed through as text |
| How does the page say it? | The card's headline is built from the percent, so the copy and the number cannot disagree; the note under the form says the tick is optional and does not change the discount |
| What if there is no offer? | Nothing renders, no code is issued, and the consent hash is byte-identical to what it was before the feature existed. A test asserts that hash |
| Is the discount conditional on the marketing tick? | No. A customer who ticks nothing still gets a code, and the code is issued identically for new, returning and removed numbers |
| How is the code made? | HMAC-SHA256 over the session secret, business id and customer id, six characters from an alphabet without lookalikes. Not derived from the phone, stable per customer, different per business, unique per business in the database |
| What happens when the percent changes? | The offer live at signup is copied onto the customer row and every evidence row, so an earlier customer keeps their percent and their code. The offer text joins the policy hash only when there is one, so old hashes still verify |
| Does the consent version move? | No. The wording a customer agreed to did not change; the offer is what they were promised, and it is recorded beside the consent, not inside it |

Verified in a browser at 390 width: the owner's card at rest and switched on, the public card with
the offer above the form, and the thank-you showing the code.

Re-checked on the rebase onto bf2a036, in a browser at 390 width with the offer live
(`scripts/capture-guard-check.cjs`, 16 checks, all passing): an empty submit is refused in the page
with no request sent, a five-digit number is refused the same way, a fresh open has both boxes
unticked and the fields empty, a valid capture is accepted and shows a six-character code, the tick
does not survive the save, and Maps, WhatsApp, Review and Instagram all leave the page. The empty
submit is tested with the browser's own validation removed, because that is the WebView case.

### The public page was shipping the whole app

Measured on a throttled profile (400 kbps, 400 ms RTT, 4x CPU) before any design work: first
contentful paint 17.1 s, 816 KB over 7 requests, one 778 KB JavaScript chunk. The scan landed on a
page that loaded the admin dashboard and the charts library before it could paint.

Every route except the public business page is now behind a lazy boundary, so the page a customer
reaches from a QR code carries only itself. Same profile, same page:

| | before | after |
| --- | --- | --- |
| first contentful paint | 17.1 s | 6.2 s |
| total transfer | 816 KB | 266 KB |
| requests | 7 | 7 |
| largest chunk | 778 KB | 228 KB (charts now 396 KB, loaded only by the analytics screens) |

Desktop, unthrottled: 128 ms to 120 ms first paint, 902 KB to 352 KB transferred, so nothing got
slower for the fast case.

`scripts/route-walk.cjs` proves the split did not break anything: 42 checks, all passing. Fourteen
public routes, eleven owner routes, ten admin routes, each opened cold with its own heading read back
(so a route that silently fell back to another page fails), plus the menu upload input and the offer
card on My digital page, and no page errors on any of the three sessions.

What is left is transfer, not execution: the entry chunk is 228 KB raw and the server does not
compress it. Gzipped it is about 72 KB, which is the difference between 6.2 s and roughly 2 s on
this profile. That belongs in its own commit, with its own numbers.

### Compressed on the way out

The split left 228 KB of raw JavaScript in the page's path. The server now compresses responses:
gzip, or brotli when the client asks for it, for anything above a kilobyte that is text, JSON,
JavaScript or SVG. Same throttled profile and same page:

| | before compression | after |
| --- | --- | --- |
| first contentful paint | 6.2 s | 2.5 s |
| total transfer | 266 KB | 77 KB |
| requests | 7 | 7 |
| largest chunk, on the wire | 228 KB | 72 KB |

Desktop, unthrottled: 108 ms first paint, 352 KB to 163 KB transferred. From the original 17.1 s and
816 KB, the page is now 2.5 s and 77 KB on a slow phone.

Two things it must not do, both checked: the JSON API still answers gzipped with `Vary:
Accept-Encoding`, so no cache can serve a compressed body to a client that cannot read it; and images
are left alone - the demo QR PNG comes back with no `Content-Encoding` at all, and uploads, invoices
and menu images are skipped by path before anything is buffered. 108 tests, the 42-route walk and the
16-check capture guard all pass with it on.

### The thank-you must not be an oracle

Returning `offer.existing` from the public capture made the response a membership test again: submit
any number, read one boolean, learn whether that business has them. It was the leak the identical-
response rule closed. The flag is gone; the response carries the code and the percent that code holds
and nothing else, so a first capture and a repeat capture of the same number are byte for byte the
same, and a number never seen before has the same shape. The thank-you reads "Your code · X% off" and
"Show it at the counter", which is honest whether it is their first or their fifth, and the card
carries the "new sign-ups" framing where it belongs.

A test now compares the two responses byte for byte, and two others assert the field is absent rather
than asserting what it said.

### A failed chunk is a message, not a white screen

The split made every route except the public page a fetch. A Suspense fallback covers a page that is
still loading; it does not cover one that fails, so a stale index.html asking for chunks a deploy
replaced would unmount the tree into a blank page. `ErrorBoundary` now wraps the routes: a chunk
failure reloads once (guarded by sessionStorage so a real error cannot loop), and if that does not
fix it the page says what happened and offers a reload and a way home. 109 tests, build clean, the
16-check capture guard still passing.

### The public page, rebuilt as soft cards

Direction C, in the real page. Presentation only: no API change, no schema change, every behaviour
kept (quick actions, menu photos and the viewer, capture form, consent, offer, hours, share, private
feedback, removal and thank-you flows).

- Its own stylesheet with tokens rather than dashboard utility classes, so the page keeps its shape
  when the dashboard palette moves.
- The hero is a rounded photograph card that fills at every width: the image is an absolute fill with
  object-fit cover, verified at 360, 390, 430 and 1280 where the image's rendered box equals the
  card's to the pixel.
- The name plate sits BELOW the photograph, not over it. Overlapping guaranteed that whatever the
  business put at the bottom of its own picture was covered by the card - the first render cut a line
  of text in half. A photograph is not a texture to be covered.
- No photograph is a designed case, not a broken one: a plate in the business's accent with its
  initials.
- The accent is derived from the cover photograph's dominant hue on the client (24x24 canvas sample,
  greys ignored), with a hue per category until it arrives, so the page paints immediately.
- Contrast is enforced, not hoped for: the accent is walked darker until white text on it reaches
  4.5:1, and the tint is walked lighter until the accent passes on top of it.
- The capture card is the loudest thing on the page: the offer is a bordered tinted strip at its top,
  the consent boxes are real checkboxes drawn as boxes and unticked by default, and the submit button
  carries the accent. The removal link moved out of the card to its own line.

Measured on the same throttled profile: first contentful paint 2,612 ms against 2,512 ms before, so
level. The page's own code is unchanged in weight; the transfer is 256 KB of which about 180 KB is
the business's cover photograph. Resizing the cover on upload is the next piece of work.

Verified by driving the real page: scripts/public-states-check.cjs, 26 checks at 390 and 1280, all
passing. Suite 109 tests, route walk 42/42.

### Pinch to read the small print, and the owner's own colour

The viewer fills the width now, but a menu photographed at an angle still has small type. Pinch scales
the page up to 4x and one finger drags it; double tap toggles 2x. The important part is that a pinch
can never be read as a page turn: two pointers means zoom and the swipe that was starting is dropped,
one pointer turns the page only when the page is not zoomed.

The accent is the owner's when they set one: businesses.theme_accent, one hex colour through the same
PATCH as the rest of the business, with a picker in My digital page and "use my photograph's colour"
to clear it. Their hue and saturation are kept and only the lightness is walked until white text
passes 4.5:1.

Measured, with a demo menu page whose content fills the sheet (earlier fixtures had their own margins
baked in, which made every screenshot look broken no matter what the CSS did):
- one photo: source 900x1200, image rendered 326x434.7, tile 328x436.7 - the tile is the image plus a
  one-pixel border, so the card ends where the menu ends
- two photos: both tiles 212 tall, images 210, both from 900x1200 sources - equal, nothing cropped
- pinch: scale 2.728 after a synthetic pinch, page counter still 1 / 1, so it did not turn the page
- accent override: #1D3B2A came back as hsl(146 34% 34%) on the page
