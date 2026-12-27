# Supabase setup

**Status: written, never executed.** No Supabase project was available in the build environment, so treat every step below as instructions rather than as something that has been proven to work here.

1. Create a project at supabase.com (free tier).
2. In the SQL editor, run `db/migrations/postgres/0001_init.sql` in full. It creates every table, index, the plan row, the RLS policies, the `handle_new_user` trigger on `auth.users`, and the `business-logos` storage bucket.
3. Copy the project URL, the anon key and the service role key into `.env`:
   ```
   DATABASE_MODE=postgres
   DATABASE_URL=postgres://postgres:PASSWORD@db.PROJECT.supabase.co:5432/postgres
   SUPABASE_URL=https://PROJECT.supabase.co
   SUPABASE_ANON_KEY=...
   SUPABASE_SERVICE_ROLE_KEY=...
   AUTH_MODE=supabase
   ```
4. `npm run migrate` applies the same migration files through the app's runner. For Postgres the runner uses the async adapter; run migrations through the Supabase SQL editor first, which is the path that was written against.
5. Auth: turn on email confirmation. With `AUTH_MODE=supabase`, the client should use `supabase.auth.signInWithPassword` and send the access token as `Authorization: Bearer ...`. The server-side bearer verification path is **not implemented in this build** — the working path is local auth. Do not switch `AUTH_MODE` until that is finished.
6. Storage: point `uploads.ts` at `supabase.storage.from('business-logos')` instead of the local directory, and store the public URL in `businesses.logo_url`.

## Verify the RLS actually isolates tenants

Sign in as a normal user with the anon key and try:

```sql
select * from businesses;                        -- only businesses you are a member of, plus published ones
select * from scan_events;                       -- only your businesses
select * from payments;                          -- read-only, your businesses
update payments set status = 'verified';         -- must affect 0 rows
select * from audit_logs;                        -- must return nothing (admin only)
```

If any of those returns another tenant's data, stop and fix the policies before deploying.
