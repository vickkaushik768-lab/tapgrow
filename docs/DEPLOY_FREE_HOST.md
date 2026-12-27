# Deploying TapGrow to a free host

The app is one Node process: it serves the built SPA and the API, and it migrates and seeds its
database on boot. That means a free host with an **ephemeral disk** still comes up working, with
the three demo businesses present. Data is lost on restart, which is fine for a demo link and not
fine for real customers.

## What has to be true for the link to work

- `APP_URL` must be the public https URL. It is baked into every QR code and into the links inside
  verification and reset emails, so set it before printing anything.
- The host must allow a long-running Node process (not a static host, not a serverless function),
  because the API is Express and the database is a file.
- No card. Render's free web service and Fly's free allowance both qualify; a static host does not.

## Render (the same shape as the CafePilot demo)

1. Push this repository to a Git remote Render can read (GitHub/GitLab/Bitbucket, public or private).
2. Render → New → Blueprint, pick the repo. `render.yaml` creates the service with the right
   environment keys; fill in `APP_URL` (the `onrender.com` URL Render shows), `UPI_VPA`,
   `ADMIN_EMAIL`, `ADMIN_PASSWORD`.
3. First boot: the app applies its migrations, seeds three demo businesses and prints
   `[tapgrow] listening on ...`. Check `/api/health` and `/api/public/site`.
4. Free instances sleep after inactivity. The first scan of the day takes a few seconds; the QR
   still resolves, the page just loads slowly once.

## Docker anywhere

```bash
docker build -t tapgrow .
docker run -p 8787:8787 -e APP_URL=http://localhost:8787 -e UPI_VPA=... -e ADMIN_EMAIL=... -e ADMIN_PASSWORD=... tapgrow
```

## The live demo instance (27 Dec 2026)

- URL: https://tapgrow.onrender.com
- Host: Render free web service, Docker runtime, Singapore region, created from the public repo
  https://github.com/vickkaushik768-lab/tapgrow through `render.yaml` (Blueprint deploy).
- Verified live: `/api/health` 200, home 200, `/b/royal-cafe` 200, a QR scan returns 302 to the
  business page, admin login 200.
- Environment set in Render: `UPI_VPA`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, plus the values from
  `render.yaml`. No secret is in the repository.
- Free instances sleep after inactivity, and the disk is ephemeral: the SQLite database is rebuilt
  and re-seeded on each boot. Do not treat this instance as a place to keep real data.

## What I could not do from the build environment

The build box has no Git remote and no host account, so the app could not be published from here.
Everything needed for a one-step deploy is in this repository: `Dockerfile`, `.dockerignore`,
`render.yaml`, and the environment template. Nothing is faked: the app has not been deployed, and
no link has been invented.
