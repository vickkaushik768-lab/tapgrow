import { env } from '../env';
import { getDb } from './index';
import { runMigrations } from './migrate';
import { seedDemo } from './seed';

const db = getDb();
runMigrations(db);
seedDemo(db, { adminEmail: env.adminEmail || undefined, adminPassword: env.adminPassword || undefined });
console.log('Seed complete.');
db.close();
