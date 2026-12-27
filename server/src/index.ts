import { createApp } from './app';
import { env } from './env';
import { getDb } from './db';
import { runMigrations } from './db/migrate';
import { seedDemo } from './db/seed';

const db = getDb();
const applied = runMigrations(db);
if (applied.length) console.log(`[db] applied migrations: ${applied.join(', ')}`);
if (env.seedDemo) seedDemo(db, { adminEmail: env.adminEmail || undefined, adminPassword: env.adminPassword || undefined });

const app = createApp(db);
app.listen(env.port, () => {
  console.log(`[tapgrow] listening on ${env.appUrl} (port ${env.port}, db ${db.dialect})`);
  if (!env.upiVpa) console.warn('[tapgrow] UPI_VPA is not set: payment intents will fail with HTTP 503 until it is.');
  if (!env.resendApiKey) console.warn('[tapgrow] RESEND_API_KEY is not set: email is written to the email_outbox table.');
});
