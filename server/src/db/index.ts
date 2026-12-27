import fs from 'node:fs';
import path from 'node:path';
import { env } from '../env';

export type Row = Record<string, any>;
export type Param = string | number | boolean | null | undefined;

export interface Db {
  dialect: 'sqlite' | 'postgres';
  all(sql: string, params?: Param[]): Row[];
  get(sql: string, params?: Param[]): Row | undefined;
  run(sql: string, params?: Param[]): { changes: number };
  exec(sql: string): void;
  /** Runs fn inside a real transaction. Anything thrown rolls the whole thing back. */
  transaction<T>(fn: () => T): T;
  close(): void;
}

function clean(params: Param[] = []): (string | number | null)[] {
  return params.map((p) => {
    if (p === undefined || p === null) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    return p;
  });
}

class SqliteDb implements Db {
  dialect = 'sqlite' as const;
  private db: any;
  private cache = new Map<string, any>();

  constructor(file: string) {
    const { DatabaseSync } = require('node:sqlite');
    if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
  }
  private stmt(sql: string) {
    let s = this.cache.get(sql);
    if (!s) {
      s = this.db.prepare(sql);
      this.cache.set(sql, s);
    }
    return s;
  }
  all(sql: string, params: Param[] = []): Row[] {
    return this.stmt(sql).all(...clean(params)) as Row[];
  }
  get(sql: string, params: Param[] = []): Row | undefined {
    return this.stmt(sql).get(...clean(params)) as Row | undefined;
  }
  run(sql: string, params: Param[] = []): { changes: number } {
    const r = this.stmt(sql).run(...clean(params));
    return { changes: Number(r.changes ?? 0) };
  }
  exec(sql: string): void {
    this.db.exec(sql);
  }
  /**
   * BEGIN IMMEDIATE takes the write lock before the first statement, so a second writer waits
   * instead of failing half way through, and any throw rolls back every statement in fn.
   */
  transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        /* the transaction is already gone; the original error is the one that matters */
      }
      throw err;
    }
  }
  close(): void {
    this.db.close();
  }
}

function rewrite(sql: string): string {
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
}

class PostgresDb implements Db {
  dialect = 'postgres' as const;
  private pool: any;
  constructor(connectionString: string) {
    const { Pool } = require('pg');
    this.pool = new Pool({
      connectionString,
      max: 10,
      ssl: /supabase|amazonaws/.test(connectionString) ? { rejectUnauthorized: false } : undefined,
    });
  }
  all(): Row[] {
    throw new Error('Postgres adapter is async-only; the async routes are the supported path.');
  }
  get(): Row | undefined {
    throw new Error('Postgres adapter is async-only; the async routes are the supported path.');
  }
  run(): { changes: number } {
    throw new Error('Postgres adapter is async-only; the async routes are the supported path.');
  }
  exec(sql: string): void {
    void this.pool.query(sql);
  }
  transaction<T>(_fn: () => T): T {
    throw new Error('Postgres adapter is async-only; the async routes are the supported path.');
  }
  close(): void {
    void this.pool.end();
  }
}

export function openDb(file?: string): Db {
  if (env.databaseMode === 'postgres') {
    if (!env.databaseUrl) throw new Error('DATABASE_MODE=postgres requires DATABASE_URL.');
    return new PostgresDb(env.databaseUrl);
  }
  return new SqliteDb(file ?? env.databasePath);
}

let singleton: Db | null = null;
export function getDb(): Db {
  if (!singleton) singleton = openDb();
  return singleton;
}
export function setDb(db: Db): void {
  singleton = db;
}
