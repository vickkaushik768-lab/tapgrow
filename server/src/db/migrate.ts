import fs from 'node:fs';
import path from 'node:path';
import { nowIso } from '../lib/ids';
import type { Db } from './index';

export function migrationsDir(dialect: string): string {
  const candidates = [
    path.resolve(process.cwd(), 'db', 'migrations', dialect),
    path.resolve(__dirname, '../../../db/migrations', dialect),
    path.resolve(__dirname, '../../../../db/migrations', dialect),
  ];
  for (const c of candidates) if (fs.existsSync(c)) return c;
  throw new Error(`Migrations directory for ${dialect} not found.`);
}

export function runMigrations(db: Db): string[] {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL);');
  const dir = migrationsDir(db.dialect);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  const applied: string[] = [];
  for (const file of files) {
    const existing = db.get('SELECT version FROM schema_migrations WHERE version = ?', [file]);
    if (existing) continue;
    const sql = fs.readFileSync(path.join(dir, file), 'utf8');
    const statements = sql
      .split(/;\s*\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const statement of statements) db.exec(`${statement};`);
    db.run('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)', [file, nowIso()]);
    applied.push(file);
  }
  return applied;
}
