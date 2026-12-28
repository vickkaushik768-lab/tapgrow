import { createApp } from './app';
import { env } from './env';
import { getDb } from './db';
import { runMigrations } from './db/migrate';
import { seedDemo } from './db/seed';
import { recordBootRestore, restoreDatabase, pushSnapshot, startDbSync } from './services/dbSync';

const dbPath = env.databasePath;

if (env.databaseMode === 'sqlite') {
  void restoreDatabase(dbPath).then((result) => {
    console.log(`[db] restore: ${result.reason}`);
    // Recorded before the fatal check, so even a refused boot leaves the reason where the health
    // check (or the next person) can see it.
    recordBootRestore(result);
    if (result.fatal) {
      // A stored snapshot exists and could not be restored. Starting on a seeded database would
      // tell every existing account that it does not exist, so fail the boot and let the host
      // retry: a restart loop is visible and recoverable, silent data loss is neither.
      console.error('[db] refusing to serve a seeded database while a stored snapshot exists; exiting so the host retries the boot');
      process.exit(1);
    }
    boot();
  });
} else {
  // Postgres or another managed database: there is no snapshot to restore.
  recordBootRestore({ state: 'not_configured', reason: `database mode is ${env.databaseMode}` });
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
  });
}
