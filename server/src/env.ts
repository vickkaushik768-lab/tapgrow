import fs from 'node:fs';
import path from 'node:path';

/** Minimal .env loader (no dependency): KEY=VALUE lines, # comments, optional quotes. */
function loadDotEnv(file = path.resolve(process.cwd(), '.env')) {
  if (!fs.existsSync(file)) return;
  const text = fs.readFileSync(file, 'utf8');
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadDotEnv();

const str = (key: string, fallback = ''): string => {
  const v = process.env[key];
  return v === undefined || v === '' ? fallback : v;
};
const num = (key: string, fallback: number): number => {
  const v = Number(process.env[key]);
  return Number.isFinite(v) ? v : fallback;
};
const bool = (key: string, fallback = false): boolean => {
  const v = str(key, '').toLowerCase();
  if (!v) return fallback;
  return v === '1' || v === 'true' || v === 'yes';
};

export const env = {
  nodeEnv: str('NODE_ENV', 'development'),
  isProd: str('NODE_ENV', 'development') === 'production',
  port: num('PORT', 8787),
  // APP_URL is authoritative. On a host that assigns the public URL itself (Render sets
  // RENDER_EXTERNAL_URL), fall back to that so a QR never points at localhost by accident.
  appUrl: str('APP_URL', str('RENDER_EXTERNAL_URL', 'http://localhost:8787')).replace(/\/$/, ''),
  appName: str('APP_NAME', 'TapGrow'),

  // data layer
  databaseMode: (str('DATABASE_MODE', 'sqlite') as 'sqlite' | 'postgres'),
  databasePath: str('DATABASE_PATH', path.resolve(process.cwd(), 'data', 'tapgrow.db')),
  databaseUrl: str('DATABASE_URL', ''),
  dbSyncSeconds: num('DB_SYNC_SECONDS', 15),
  /** First wait before a failed signup snapshot is retried; doubles up to a minute. */
  dbSyncRetryBaseMs: num('DB_SYNC_RETRY_BASE_MS', 2000),
  /** How long snapshots may keep failing before new signups are refused rather than accepted and lost. */
  dbSyncSignupOutageMs: num('DB_SYNC_SIGNUP_OUTAGE_MS', 120000),
  // The SQLite snapshot holds every account, so it lives in a PRIVATE bucket. The public
  // storage bucket is for images the product serves to browsers and nothing else.
  dbSyncBucket: str('DB_SYNC_BUCKET', 'tapgrow-private'),

  // auth
  authMode: (str('AUTH_MODE', 'local') as 'local' | 'supabase'),
  sessionSecret: str('SESSION_SECRET', ''),
  sessionTtlDays: num('SESSION_TTL_DAYS', 30),
  supabaseUrl: str('SUPABASE_URL', ''),
  supabaseAnonKey: str('SUPABASE_ANON_KEY', ''),
  supabaseServiceRoleKey: str('SUPABASE_SERVICE_ROLE_KEY', ''),
  supabaseStorageBucket: str('SUPABASE_STORAGE_BUCKET', 'business-logos'),

  // payments (UPI - the only live provider in this build)
  upiVpa: str('UPI_VPA', ''),
  upiPayeeName: str('UPI_PAYEE_NAME', 'TapGrow'),
  upiMerchantCode: str('UPI_MERCHANT_CODE', ''),
  razorpayKeyId: str('RAZORPAY_KEY_ID', ''),
  razorpayKeySecret: str('RAZORPAY_KEY_SECRET', ''),
  razorpayWebhookSecret: str('RAZORPAY_WEBHOOK_SECRET', ''),

  // email
  resendApiKey: str('RESEND_API_KEY', ''),
  mailFrom: str('MAIL_FROM', 'TapGrow <no-reply@tapgrow.in>'),

  // bootstrap
  adminEmail: str('ADMIN_EMAIL', ''),
  adminPassword: str('ADMIN_PASSWORD', ''),

  // privacy + limits
  ipHashSalt: str('IP_HASH_SALT', ''),
  rateLimitWindowMs: num('RATE_LIMIT_WINDOW_MS', 60_000),
  rateLimitMax: num('RATE_LIMIT_MAX', 120),
  authRateLimitMax: num('AUTH_RATE_LIMIT_MAX', 10),
  uploadDir: str('UPLOAD_DIR', path.resolve(process.cwd(), 'uploads')),
  storageBackend: (str('STORAGE_BACKEND', 'local') as 'local' | 'supabase'),
  // A free host with an ephemeral disk wipes local uploads on restart; the UI says so.
  storageEphemeral: bool('STORAGE_EPHEMERAL', true),
  maxLogoBytes: num('MAX_LOGO_BYTES', 512 * 1024),
  seedDemo: bool('SEED_DEMO', true),
  // Customer capture on the public page. OTP is not built (SMS needs DLT registration, WhatsApp
  // needs Meta), so the flag exists and defaults to off. Switching it on refuses captures with a
  // clear not_configured error instead of ever pretending a number was verified.
  captureRequireOtp: bool('CAPTURE_REQUIRE_OTP', false),
};

export type Env = typeof env;

/** Things the product cannot do until the owner supplies a credential. Reported, never faked. */
export function integrationStatus() {
  return {
    payments: {
      provider: 'upi',
      configured: Boolean(env.upiVpa),
      missing: env.upiVpa ? [] : ['UPI_VPA'],
      note: 'UPI intent + QR are generated server-side. Without UPI_VPA the app refuses to create an intent (HTTP 503) instead of printing a QR that goes nowhere.',
    },
    razorpay: {
      provider: 'razorpay',
      implemented: false,
      configured: Boolean(env.razorpayKeyId && env.razorpayKeySecret),
      note: 'Adapter is a documented stub (not implemented). Payments run on UPI per the owner instruction.',
    },
    email: {
      provider: 'resend',
      configured: Boolean(env.resendApiKey),
      missing: env.resendApiKey ? [] : ['RESEND_API_KEY'],
      note: 'Without RESEND_API_KEY, mail is written to the email_outbox table (status queued) so verification and reset tokens stay testable in the app log.',
    },
    supabase: {
      configured: Boolean(env.supabaseUrl && env.supabaseServiceRoleKey),
      missing: [
        ...(env.supabaseUrl ? [] : ['SUPABASE_URL']),
        ...(env.supabaseAnonKey ? [] : ['SUPABASE_ANON_KEY']),
        ...(env.supabaseServiceRoleKey ? [] : ['SUPABASE_SERVICE_ROLE_KEY']),
      ],
      note: 'Local SQLite + built-in auth is the default. Supabase/Postgres mode is implemented in the data layer and migrations but cannot be verified without credentials.',
    },
  };
}
