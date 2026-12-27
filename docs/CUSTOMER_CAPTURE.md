# Customer capture on the public page

A customer who scans a business's QR lands on that business's page and can leave a name, an Indian
mobile number and an optional birthday. The record goes into `customers`, with the exact consent
wording they were shown kept beside it. They can also ask to be removed, from the same page.

Built on branch `feature/customer-capture`. Nothing here sends a message or needs Meta, WhatsApp or
a payment account.

## What the customer sees

1. The page as it was: logo, name, category, open/closed, description, address, map link.
2. Three quick actions: Review us, WhatsApp, Call now.
3. A champagne-bordered card: "Get offers from {business}. Leave your number. Takes ten seconds."
4. Tapping it opens the form in place: name, mobile with a +91 prefix, an optional birthday (day and
   month only), then a Messages box with two separate checkboxes and one line saying both are
   optional.
5. "Save my details" replaces the card with a thank-you, a line saying what that means, and a link:
   "Ask {business} to remove my details". Below the closed card there is always a quieter link:
   "Already on this list and want out? Ask to be removed".
6. Removal asks only for the number, and answers "If that number is on this business's list, it has
   been removed and will not be messaged again."

The sample page (`/demo`, the seeded businesses) never shows the card and the API refuses captures
for it, so no real number is ever written into demo data.

## The consent rule

A captured number is **not** marketing-eligible. Eligibility comes only from a ticked box, per
channel, and `customers.marketing_eligible` is derived from those flags.

- Both boxes are unticked by default. Nothing about the page depends on them.
- Every capture writes one `customer_consents` row per channel, granted or declined. A repeat visit
  that leaves a box empty is itself evidence that the box was offered and not taken.
- Consent flags only ever go up. Unticking later is not a withdrawal, and an existing customer's
  name and birthday are never changed by a capture: the endpoint is unauthenticated, so anyone who
  knows a number could otherwise rewrite that person's record. Only an empty name is filled in.
- A number on the business's do-not-message list is never re-subscribed by a fresh tick, and a tick
  from that number is recorded as **refused** (`granted = 0`), never as consent. The flags and the
  evidence always agree.

### Where the wording lives, and how it is versioned

`server/src/services/consent.ts` holds `CONSENT_POLICY_VERSION`, the text of each channel, the
optional notice that sits beside both boxes, and the withdrawal notice with its own version. The
page fetches that copy from `GET /api/public/consent` and renders it, so the text displayed is the
text stored.

Each consent row keeps `policy_version`, `policy_text`, `notice_text`, `policy_hash`, `source`,
`ip_hash`, `user_agent` and `created_at`. The hash is SHA-256 over `policy_text`, two newlines and
`notice_text`, so changing either string changes the hash.

To change the wording: edit the text **and** bump the version in the same commit. Old rows keep
their own copy, so an agreement made under an earlier version still reads correctly afterwards.
Editing text without bumping the version would rewrite history and destroy the evidence, so it is
the one thing not to do.

## Removal

`POST /api/public/customers/withdrawal` takes a business slug and a number. It records a
`customer_withdrawals` row with the notice text, version and hash, then sets `unsubscribed_at`, clears
both consent flags and sets `marketing_eligible` to 0. Marketing stops immediately rather than
waiting for an admin, because the safe direction for a privacy request is to stop first.

- The answer is identical whether or not the number is on the list, so the endpoint cannot be used
  to find out who is.
- A later visit with a ticked box does not re-subscribe them.
- An admin can put the number back from the customer list ("Add back"), which requires a note, is
  audited, and marks the request honoured. It clears the block only: consent stays at zero, so the
  customer has to tick a box themselves before anything can be sent.
- The abuse case is deliberate and documented: anyone who knows a number can stop messages to it.
  Three things make it visible and expensive rather than silent:
  - the owner is notified in the dashboard every time a removal is recorded, with the number and the
    business, so a rising count is seen as it happens;
  - removals are capped per business (20 an hour), per number (5 an hour) and per caller (60 an
    hour), so emptying a list takes hours and cannot be done quietly;
  - the owner's dashboard and the admin screen both list every removal individually, with its time,
    so a burst is something a person can see and reverse.
  Without an OTP a removal cannot be attributed to the phone's owner, and this does not pretend
  otherwise. The aim is that abuse costs more than it gains and leaves a trail.

## Schema

`db/migrations/sqlite/0009_customers.sql` (applied) and `db/migrations/postgres/0010_customers.sql`
(written, not executed).

- `customers`: one row per business per number, `UNIQUE (business_id, phone_e164)`. Stores the raw
  input as `phone_raw` and the normalised `+91XXXXXXXXXX`. Birthday is `birth_month` and `birth_day`
  only: no year, so no age is collected and no fake year is invented.
- `customer_consents`: append-only evidence, one row per channel per capture.
- `customer_withdrawals`: append-only record of stop requests, honoured or not.

`scan_id` is TEXT in SQLite and UUID in the Postgres target. Both write paths (capture and the
existing click events) store a value only when it parses as a UUID and otherwise store null, so a
stray query parameter can neither fail a customer nor break the Postgres column.

## Atomicity

`Db.transaction(fn)` was added to the data layer (`server/src/db/index.ts`): SQLite runs
`BEGIN IMMEDIATE`, commits on return and rolls back on any throw; the Postgres stub throws, because
that adapter is async-only. A capture writes the customer row and every evidence row inside one
transaction, so a failure cannot leave consent flags with no evidence behind them. A test forces the
second evidence insert to fail and asserts that neither the customer nor any consent row survives.

Two simultaneous captures of the same number are handled by catching the unique violation, re-reading
the winner's row and continuing as a repeat visit, rather than failing the customer with a 500.

## Where the owner sees their own list

`/app/customers` is the owner's view, and it is scoped to the business in the page: the id comes from
the path and a membership check, never from a query parameter. It shows their own totals, their own
rows, and their own removal requests. An owner cannot read another business's rows or totals through
it, which a test asserts directly.

`/admin/customers` is the platform view for the master admin: every business, a business filter, and
totals that follow the filter rather than staying platform-wide.

## Migrations and why 0009 is frozen

`0009_customers.sql` has already run on a real database, and the runner records applied filenames and
skips them, so it is frozen: editing it in place would leave that database without the new columns
while the code inserts into them, which is a 500 on every capture. Everything added afterwards is a
new file: `0010_consent_evidence_and_withdrawals.sql` adds `notice_text` and the withdrawals table.
`tests/api/migrations.test.ts` builds a database that stopped at 0009, runs the remaining migrations,
and then captures a customer, so this class of mistake cannot pass again.

## Durability: what it writes to today, and the move to Postgres

Captures are written to the existing SQLite database, the same one that holds every business, and
each capture asks for a snapshot immediately instead of waiting for the fifteen-second tick. The push
is fire-and-forget, so the customer is not kept waiting, and it is coalesced: at most one snapshot
runs at a time and one more runs after it, and the fifteen-second timer goes through the same path,
so a burst of captures cannot start twenty concurrent `VACUUM INTO`s and uploads.

That makes a customer list as durable as everything else TapGrow stores, which is a stopgap, not a
guarantee: a crash can still lose the seconds between the write and the snapshot, and the free Render
disk is wiped on every deploy.

The target is Postgres, and this is a **port, not a switch**. `Db.transaction()` throws on the
Postgres adapter by design, because that adapter is async-only, and capture depends on the
transaction. So:

1. Every read and write goes through `server/src/services/customers.ts`, so porting means rewriting
   that one file's queries as async and giving it its own `pg` client. That is real work, not a flag.
2. `db/migrations/postgres/0010_customers.sql` is the matching schema, with RLS on and no policies,
   so only the server's service role can touch it.
3. The existing data layer cannot move wholesale either: its Postgres adapter is still a stub that
   throws everywhere. Moving TapGrow itself to Postgres is the 272-call-site rewrite described in the
   build plan, and it has not happened.

Until then, `Admin → Customers → Export CSV` is the offline copy, and every export is written to
`audit_logs` with the admin, the scope and the time.

## OTP

Not built, and nothing pretends it was. SMS OTP in India needs DLT Principal Entity registration at
about ₹5,900 including GST per operator portal plus business documents; WhatsApp authentication
templates need the Meta account that does not exist yet. So:

- The phone number is captured unverified, and `customers.phone_verified_at` is ready for the day a
  verification step exists.
- `CAPTURE_REQUIRE_OTP=true` refuses captures with a clear `not_configured` error rather than
  accepting an unverified number while claiming otherwise. It defaults to off.

## Limits and privacy

- 5 captures per business per number per hour, so five attempts on someone else's number cannot lock
  them out of a different business. 200 captures per caller per hour, because a queue of customers
  on one shop's wifi shares a public IP. 60 removal requests per caller per hour. All in memory and
  per process; a multi-instance deploy needs a shared store, which is noted rather than hidden.
- The IP address is never stored. `ip_hash` is the same salted, daily-rotating visitor key the scan
  events use (`server/src/lib/privacy.ts`): SHA-256 over the session secret, the date, the IP and the
  user agent, truncated to 20 characters.
- The public write rate limit (120 requests a minute per IP) also applies.

## Admin screen

`/admin/customers`: totals including how many asked to be removed, filter by business, search by name
or number, filter by consent and by birthday month, paged 50 at a time with the real total shown,
and a CSV export. Read-only on consent by design: an admin typing a tick is not evidence that a
customer agreed to anything. The one write is "Add back", which needs a note and is audited.

The CSV carries, per channel, the consent state, its timestamp, the version, the exact wording and
its hash, plus the optional notice. Cells that start with `=`, `+`, `-` or `@` are prefixed with an
apostrophe so a name cannot run as a formula in Excel, which also keeps a `+91` number as text.

## Not built yet

Coupons (TapGrow has no coupon system, so nothing is gated on a coupon), STOP and NO handling on an
inbound channel, and any sending. Those belong with the WhatsApp work and the campaigns.

## Tests

`tests/api/customers.test.ts`, 24 tests: number normalisation, consent copy, capture without
consent, capture with consent and the stored hash over wording plus notice, no rename and no birthday
by a stranger, one record per business and number, no withdrawal by unticking, identical answers for
new, known and removed numbers, per-business throttling, per-business separation, validation,
birthday storage, a stray scan id, unpublished and sample pages, atomic rollback of a failed capture,
the transaction primitive, the withdrawal path end to end including the admin restore, admin
authorisation for owners as well as anonymous callers, paging, filters, and the export's per-channel
evidence, formula guard and audit row. All numbers are fictional.

## The capture offer

The owner can attach a discount to leaving a number, because a list nobody joins is worth nothing.
It is off until they turn it on, and a business with no offer is untouched by any of this: no badge,
no copy, no code, and exactly the consent hashes it produced before the feature existed.

- **Set by the owner** in My digital page, on its own endpoint (`PATCH /api/businesses/:id/capture-offer`)
  rather than as a field on the business form, so the percent is validated (whole numbers, 5 to 90,
  default 20) instead of passed through as text. The response carries the server's own wording, so the
  owner reads what the customer will read.
- **On the public card**, above the form, as the card's own headline: "20% off your next order", built
  from the percent so the two cannot disagree. The form says plainly that the two message boxes are
  optional and that ticking one does not change the discount.
- **The discount is not the price of consent.** A customer who ticks nothing still gets a code, and
  the code is issued the same way whether the number is new, returning or removed, so the answer
  cannot be used to probe a list.
- **The code** is six characters from an alphabet without O/0, I/1, S/5, B/8 or Z/2, because it gets
  read out loud at a counter. It is derived with HMAC-SHA256 over the session secret, the business id
  and the customer id, so nothing about the phone number survives into it, it is stable for that
  customer, and it differs between businesses. It is stored on the customer row, unique per business,
  and searchable from the owner's Customers list (and the admin list) by the code itself.
- **Frozen evidence.** The offer text and percent are copied onto every consent evidence row of the
  capture, and the offer text joins the policy hash only when there is one. Changing the percent later
  does not rewrite what an earlier customer was promised: their row, their evidence and their code all
  keep the offer that was live at their signup. Switching the offer off changes nothing for them
  either.
- **In the export**, the CSV gains the code, the percent and the offer wording shown at signup.

`CONSENT_POLICY_VERSION` is deliberately unchanged: the consent wording and notice did not move, so
bumping it would tell the customer they were asked something new when they were not. The offer is
evidence of what they were promised, not of what they agreed to.
