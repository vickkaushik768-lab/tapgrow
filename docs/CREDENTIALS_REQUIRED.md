# Credentials and decisions still required

| Item | Who supplies it | What it unlocks | Current state |
| --- | --- | --- | --- |
| `UPI_VPA` | Owner | Payment QR and intents | Set locally to `vicky876@fam`; confirm it is the account that should receive money |
| UPI payee name | Owner | Name shown in the payer's app | Defaults to `TapGrow` |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Owner (or generated) | First admin login | Created in `.env`; must be changed after first login |
| `SESSION_SECRET` | Generated | Cookie signing | Generated |
| Supabase project URL, anon key, service role key | Owner | Postgres, RLS, Storage | Missing — local SQLite is the working path |
| `RESEND_API_KEY` + verified sending domain | Owner | Real email delivery | Missing — mail lands in `email_outbox` |
| `DATABASE_URL` (if not Supabase) | Owner | Postgres hosting | Missing |
| Legal review | A lawyer | Privacy, terms, refund | Drafts only |
| GSTIN / registered address | Owner | Tax-compliant receipts | Missing |
| Card printer / supplier details | Owner | Real manufacturing | One placeholder supplier row |

## What the owner must do himself

- Enter the UPI ID into the environment or Admin → Settings.
- Make one ₹1 test payment to confirm the QR works with his bank app.
- Create the Supabase project if Postgres is wanted, and paste the keys.
- Create the Resend account and verify a domain.
- Have the legal pages reviewed.
- Any KYC, GST registration or bank detail change: those are his, not the agent's.
