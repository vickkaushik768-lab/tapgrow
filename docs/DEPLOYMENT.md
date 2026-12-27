# Deployment

Hosting must stay on a free tier. Nothing in this build needed a card.

## Option A — single Node process (simplest, free tiers exist)

Works on Render's free web service, Fly.io's free allowance, or a small VPS.

```bash
npm ci
npm run build
NODE_ENV=production APP_URL=https://your-domain npm start
```

Environment: everything in `.env.example`. Minimum for a working launch: `APP_URL`, `SESSION_SECRET`, `UPI_VPA`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `DATABASE_PATH` (a persistent volume) or `DATABASE_URL`.

Notes:
- Free instances sleep. A sleeping instance makes QR scans slow on the first hit of the day; a paid always-on instance or a scheduled ping fixes it.
- SQLite needs a persistent disk. If the host gives none, use Postgres (Supabase free tier) and accept that the Postgres path is unverified in this build.
- `APP_URL` must be the public https URL: it drives the QR target, cookie `Secure`, and the links inside verification and reset emails.

## Option B — static frontend + API

Cloudflare Pages can serve `web/dist` (the project's earlier demos already live on pages.dev). Point `/api`, `/q` and `/uploads` at the API host with a proxy rule. Cookie auth is same-site, so the API must be on the same registrable domain (for example `app.example.com` and `api.example.com` are fine; two unrelated domains are not without changing the cookie policy).

## After the first deploy

1. Log in as the bootstrap admin, change the password, then remove `ADMIN_PASSWORD` from the environment.
2. Create one real business, publish it, scan the QR with a phone on mobile data (not shop wifi).
3. Make one real UPI payment and verify it.
4. Set up a backup: `sqlite3 data/tapgrow.db ".backup /backups/tapgrow-$(date +%F).db"` daily, or Supabase's built-in backups.
5. Point a domain at it. The QR codes already printed encode `APP_URL`, so **do not change the domain after printing cards** unless you keep the old host redirecting.
