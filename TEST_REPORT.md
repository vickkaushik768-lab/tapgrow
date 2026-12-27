# Test report

Run on 27 December 2026 in the build workspace. Every number below comes from a command that was actually executed.

## Commands

```
npx tsc -p tsconfig.json --noEmit                    → clean, no errors
npm run build:web                                    → vite build, 476 modules
npm run build:server                                 → esbuild bundle, dist/server.cjs
npx vitest run --config vitest.config.ts             → 31 passed
npx playwright test -c tests/e2e/playwright.config.ts → 10 passed (5 desktop, 5 mobile)
```

## Unit tests (14)

`tests/unit/core.test.ts`

- QR identifier: 500 generated codes are unique, match `^TG[A-HJ-NP-Z2-9]{9}$`, and contain no `0/O/1/I`
- Slug generation; month arithmetic without end-of-month rollover
- Password hashing/verification; weak-password rejection
- Link validation: `javascript:`, `data:`, credentials-in-URL and `localhost` rejected; bare domain normalised to https
- Google review URL only accepts Google hosts (`g.page`, `google.com`, `search.google.com`, `maps.app.goo.gl`)
- UPI deep link: correct `pa`, `am=999.00`, `cu=INR`, `tn`, `tr`
- UPI VPA resolved per call, database setting overriding the environment variable
- Device/OS classification for scan records
- Receipt PDF renders and includes the UPI ID field

## API tests (17)

`tests/api/journey.test.ts`, against a real Express app and a real (in-memory) database:

- Full journey: register → create business → trial → publish → public page → QR scan redirect → click event → analytics reflect both
- QR code unchanged after a destination edit
- PNG / SVG / print-ready PDF downloads all valid
- Tenant isolation: a second account gets 403/404 on read, write, QR, analytics and billing of another business, and sees an empty business list
- Per-business trials: second trial on the same business returns 409; a second business has no entitlement
- Expired trial: dashboard writes return 403 `subscription_required`, reads still work, public page and QR keep working
- UPI: intent carries the live VPA and ₹999.00; submission records the VPA on the payment; a business cannot verify its own payment (403); duplicate reference 409; admin verification opens the month, issues an invoice number, and a verified payment cannot be rejected
- VPA change: new intents use the new ID, old payments keep the old ID
- Missing VPA: intent returns 503 `not_configured` with `missing: ['UPI_VPA']` — it does not print a dead QR
- Card order: PIN validation, duplicate open order refused, illegal status jump refused (409), full status chain walks, artwork PDF and production export valid
- Admin: ordinary user 403, admin 200, audit log populated, integrations report Razorpay as not implemented
- Suspension takes the public page down and blocks writes; reinstatement restores it
- Auth: weak password 400, duplicate email 409, password reset revokes the old password and cannot be replayed, email verification consumes its token
- Uploads: SVG rejected, real 1×1 PNG accepted and served

## Browser tests (10)

`tests/e2e/journey.spec.ts`, Chromium, 1440×960 and Pixel 7:

1. Home renders the headline and ₹999; demo page opens; demo QR redirects to the right page and records a scan
2. Register → onboarding → create business → QR ready → start trial → dashboard with "Free trial · 7 days left" → My QR → Analytics
3. Public page shows only that business and its three destinations
4. UPI: create intent (shows ₹999 and `vicky876@fam`), submit reference, admin verifies in a separate session, business sees "verified" and a receipt link
5. A business cannot reach `/admin`

Screenshots for each step are in `screenshots/` (26 files, desktop and mobile) and were inspected visually: the hero card renders with a real QR, the dashboard hierarchy reads correctly, and the public page is legible at 412 px wide.

## What these tests do not cover

- A real UPI payment through Google Pay (no live VPA test was made)
- Supabase/Postgres execution and the RLS policies
- Email delivery through Resend
- Load, concurrency and rate limiting under real traffic
- Payment amounts above/below the plan price (the verifier refuses a mismatch, but only that code path is covered)

## Update: landing page and private feedback

- `npx tsc --noEmit`: clean.
- `npm run build`: clean (web bundle plus server bundle).
- `npx vitest run`: 36 passed (14 unit, 22 API). New API tests cover the public payload (cover, Maps link derivation, opening hours), malformed opening hours rejected, feedback submit, owner list, status change, reply, cross-business isolation, and admin-only access.
- `npm run test:e2e`: 12 passed (6 scenarios on desktop and mobile). New scenario submits private feedback on the public page and confirms it appears on the dashboard Feedback page, and that the review destination is still a plain outbound Google link.
- Not tested: any Supabase storage call (adapter never executed, no credentials), and a real UPI payment against a bank app.

## Update: referral programme

- `npx vitest run`: 37 passed (14 unit, 23 API). The new test covers code generation, the share link, signup with a code, an unknown code being ignored, no credit before payment, a credit created when the admin verifies the referred business's first payment, applying the credit (a month added, days left above 30), and a second apply returning 400.
- `npx tsc --noEmit` and `npm run build`: clean.
- Not run yet: the Playwright suite for the new Referrals page, and the deploy of this section (the live site is still on the section 2-3 commit).

## Update: admin referral controls

- `npx vitest run`: 39 passed (14 unit, 25 API). The new test covers a pending reward that cannot be applied, admin approval, then a successful apply; flagging a referral with a reason; switching the programme off for a business so a later signup with the same code is not recorded; and an owner being refused the admin endpoint.
- `npx tsc --noEmit` and `npm run build`: clean.
- Not yet deployed: this section is committed but the live site still runs the section 5 build.

## Final sweep: sections 7 and 8

- `npx tsc --noEmit`: clean.
- `npm run build`: clean (web bundle plus server bundle).
- `npx vitest run`: 42 passed (14 unit, 28 API). New in this pass: ten read endpoints and five write endpoints of another owner's business all refused; a 600 KB upload rejected with the size message; a client trying to set its own referral months or spend an unapproved credit refused.
- `npm run test:e2e`: 14 passed (7 scenarios on desktop and 7 on mobile), including signup, onboarding, publish, public page, private feedback, referrals page, the new analytics cards, the UPI payment with admin verification and receipt, and the admin guard.
- Client bundle secret scan: no match for service_role, SUPABASE_SERVICE_ROLE_KEY, sb_secret, the Supabase URL, the project ref or a JWT prefix in the built assets.
- Deployed and proven on the live site: durable SQLite (account and business survived a restart), Supabase image storage (logo and cover survive a restart), sections 4-6 features.
- Not run, and stated as such: nothing exercises Postgres, because the Postgres adapter is a stub; RLS policies are written but not applied; no real UPI payment has been made against a bank app; email still goes to the email_outbox table because there is no Resend key.

## 27 December 2026 - Android packaging run

| Check | Command | Result |
| --- | --- | --- |
| TypeScript | `npx tsc --noEmit` | 0 errors |
| Production build | `npm run build` | web bundle + `dist/server.cjs` built |
| Unit and API tests | `npm test` | 42 passed (2 files) |
| Browser scenarios | `npm run test:e2e` | 14 passed (7 scenarios x desktop + mobile), 44s |
| Android debug build | `./gradlew assembleDebug` | BUILD SUCCESSFUL, app-debug.apk 4.3 MB |
| Android release build | `./gradlew assembleRelease` | BUILD SUCCESSFUL, app-release.apk 3.4 MB, signed |

APK inspection (`aapt dump badging`, `apksigner verify --print-certs`):

- `package: name='com.tapgrow.app' versionCode='1' versionName='1.0.0'`
- `targetSdkVersion:'35'`, `sdkVersion:'23'`
- `uses-permission: android.permission.INTERNET` (plus the androidx
  `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`), nothing else
- `application-label:'TapGrow'`, launchable activity `com.tapgrow.app.MainActivity`
- signed: `CN=TapGrow, O=TapGrow, L=Patna, ST=Bihar, C=IN`, SHA-256
  `ae63bb5f023bd92704c22b9373922b0298eceeff49949a9e56ecaecce972334c`
- no `application-debuggable` flag on the release APK

Secret scan of the APK contents: no match for `service_role`, `SUPABASE_SERVICE`, `sk_live`,
`rzp_live`, `DATABASE_URL`, `postgres://`, `SESSION_SECRET`, no Supabase JWT and no `sb_secret_`
key.

Not tested: running the APK on a device or emulator. This environment has no KVM, so there is
no emulator; the first real run will be on Vicky's phone.

## 27 December 2026 — customer capture run

```
npx tsc -p tsconfig.json --noEmit   → clean
npm run build:web                   → vite build, clean
npm run build:server                → esbuild bundle, dist/server.cjs
npx vitest run --config vitest.config.ts → 60 passed (46 existing + 14 new)
```

New: `tests/api/customers.test.ts`, 14 tests.

- Mobile normalisation: `9876543210`, `98765 43210`, `+91 98765-43210`, `09876543210` and
  `919876543210` all become `+919876543210`; a 5-digit number, a US number and an empty string are
  refused
- Consent copy is served with a version and one entry per channel
- A capture with no tick creates the customer and leaves it not eligible; both channels are recorded
  as declined, with the version attached
- A ticked box stores the served text and a hash that matches `sha256(text)`, plus a hashed IP and
  the source
- The same number twice on one business stays one row, keeps the grant when the box is unticked
  later, and updates the name
- The same number on two businesses is two rows with separate consent
- A bad number, an impossible birthday (30 February) and a one-character name are rejected
- A birthday is stored as day and month with no year column
- An unpublished page and the sample page both refuse capture
- The sixth capture of one number inside an hour is refused
- The admin list is closed to anonymous callers; the admin sees the row with its consent version and
  the totals; the consent filter and birthday-month filter work; an invalid month is a 400
- The CSV carries the consent version, never the wording, and writes a `customers.exported` audit row

Browser check, run locally on a seeded instance, screenshots kept in `/downloads/tapgrow-capture/`:
the phone page renders unchanged, the hours panel opens, the capture card expands, the form fills,
the thank-you state replaces it, and the admin list renders at 1280 and at 390 with no console
errors.

Not tested, because they cannot be: real OTP, WhatsApp delivery, coupons, STOP handling. Nothing in
this change claims any of them.

## 27 December 2026 — customer capture, review pass 1

```
npx tsc -p tsconfig.json --noEmit   → clean
npm run build:web                   → clean
npm run build:server                → clean
npx vitest run --config vitest.config.ts → 70 passed (46 existing + 24 capture)
```

New tests that fail on the pre-review code:

- A stranger submitting a different name and birthday cannot change either on an existing customer
- A withdrawal stops marketing at once, cannot be undone by a fresh tick, answers the same for an
  unknown number, and is restored by an admin as a cleared block with consent still at zero
- New, known and removed numbers get an identical status and an identical message
- Five captures at one business do not block the same number at another
- A capture whose second evidence insert fails leaves neither a customer row nor a consent row, and
  `Db.transaction` rolls back on throw
- The export carries per-channel wording and hashes, prefixes a formula-shaped name with an
  apostrophe, and forces `+91` to text
- Paging reports the real total and `hasMore`

Browser check on a fresh instance, screenshots in `/downloads/tapgrow-capture/`: two customers, one
eligible and one removed, the removal form and its confirmation, the admin list at 1280 and 390 with
the removed badge and the Add back action. No console errors.

## 27 December 2026 — menu photo viewer

Checked with `scripts/viewer-check.cjs` against a local instance at 390x844 (mobile emulation):

- the dialog is labelled "Menu photo 1 of 2" and focus lands on Close when it opens
- Tab pressed six times never leaves the dialog
- a horizontal pointer drag turns the page (2 of 2), the reverse drag returns, and a mostly vertical
  drag changes nothing
- Escape closes the viewer and focus returns to the thumbnail that opened it
- Previous and Next still move between photos, and Close closes

No console or page errors. `npx vitest run` is unchanged at 87 passing; this change touches only the
viewer's interaction.
