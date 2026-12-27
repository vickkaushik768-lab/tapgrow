import { createApp } from './app';
import { env } from './env';
import { getDb } from './db';
import { runMigrations } from './db/migrate';
import { seedDemo } from './db/seed';
import { restoreDatabase, pushSnapshot, startDbSync } from './services/dbSync';

const dbPath = env.databasePath;

if (env.databaseMode === 'sqlite') {
  void restoreDatabase(dbPath).then((result) => {
    console.log(`[db] restore: ${result.reason}`);
    boot();
  });
} else {
  boot();
}

function boot() {
const db = getDb();
const applied = runMigrations(db);
if (applied.length) console.log(`[db] applied migrations: ${applied.join(', ')}`);
if (env.seedDemo) seedDemo(db, { adminEmail: env.adminEmail || undefined, adminPassword: env.adminPassword || undefined });

startDbSync(dbPath);
console.log(`[db-sync] snapshots go to the private bucket ${env.dbSyncBucket} every ${env.dbSyncSeconds}s`);
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    void pushSnapshot(dbPath).finally(() => process.exit(0));
  });
}

const app = createApp(db);
app.listen(env.port, () => {
  console.log(`[tapgrow] listening on ${env.appUrl} (port ${env.port}, db ${db.dialect})`);
  if (!env.upiVpa) console.warn('[tapgrow] UPI_VPA is not set: payment intents will fail with HTTP 503 until it is.');
  if (!env.resendApiKey) console.warn('[tapgrow] RESEND_API_KEY is not set: email is written to the email_outbox table.');
});
}
