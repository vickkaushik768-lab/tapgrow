import { getDb } from './index';
import { runMigrations } from './migrate';

const db = getDb();
const applied = runMigrations(db);
console.log(applied.length ? `Applied migrations: ${applied.join(', ')}` : 'No pending migrations.');
db.close();
