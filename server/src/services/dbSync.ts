import fs from 'node:fs';
import path from 'node:path';
import { env } from '../env';

/**
 * Keeps the SQLite file durable on a host whose disk is wiped on restart.
 *
 * The database itself is written by SQLite as usual; this module parks a snapshot in the Supabase
 * bucket and pulls it back at boot. Two rules keep that safe:
 *   1. A boot download only replaces the local file when the stored snapshot is genuinely newer.
 *   2. Every upload is written to a temporary key first and then moved into place, so a crash
 *      half-way through never leaves a truncated database as the thing the next boot downloads.
 *
 * The honest limitation: a crash between two syncs loses the writes since the last sync. The
 * interval is DB_SYNC_SECONDS (default 15) and a final sync runs on SIGTERM.
 */

const BUCKET = () => env.supabaseStorageBucket;
const KEY = 'db/tapgrow.db';
const META_KEY = 'db/tapgrow.db.meta';

function configured(): boolean {
  return Boolean(env.supabaseUrl && env.supabaseServiceRoleKey);
}

function headers(extra: Record<string, string> = {}): Record<string, string> {
  return { Authorization: `Bearer ${env.supabaseServiceRoleKey}`, ...extra };
}

function objectUrl(key: string): string {
  return `${env.supabaseUrl}/storage/v1/object/${BUCKET()}/${key}`;
}

async function putObject(key: string, body: Buffer, contentType: string): Promise<void> {
  const res = await fetch(objectUrl(key), {
    method: 'POST',
    headers: headers({ 'Content-Type': contentType, 'x-upsert': 'true' }),
    body: new Uint8Array(body),
  });
  if (!res.ok) throw new Error(`upload ${key} failed (${res.status}): ${(await res.text()).slice(0, 160)}`);
}

async function getObject(key: string): Promise<Buffer | null> {
  const res = await fetch(objectUrl(key), { headers: headers() });
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new Error(`download ${key} failed (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

async function moveObject(from: string, to: string): Promise<void> {
  const res = await fetch(`${env.supabaseUrl}/storage/v1/object/move`, {
    method: 'POST',
    headers: headers({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ bucketId: BUCKET(), sourceKey: from, destinationKey: to }),
  });
  if (!res.ok) throw new Error(`move ${from} -> ${to} failed (${res.status}): ${(await res.text()).slice(0, 160)}`);
}

interface SnapshotMeta {
  updatedAt: string;
  bytes: number;
  seq: number;
  key?: string;
}

function readMeta(raw: Buffer | null): SnapshotMeta | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw.toString('utf8')) as SnapshotMeta;
    if (!parsed.updatedAt) return null;
    return parsed;
  } catch {
    return null;
  }
}

/** Restores the stored snapshot into dbPath when it is newer than what is on disk. */
export async function restoreDatabase(dbPath: string): Promise<{ restored: boolean; reason: string }> {
  if (!configured()) return { restored: false, reason: 'storage is not configured, starting from the local file or the seed' };
  try {
    const meta = readMeta(await getObject(META_KEY));
    if (!meta) return { restored: false, reason: 'no stored snapshot yet, starting from the seed' };
    const localMtime = fs.existsSync(dbPath) ? fs.statSync(dbPath).mtimeMs : 0;
    const remoteTime = new Date(meta.updatedAt).getTime();
    if (!Number.isFinite(remoteTime) || remoteTime <= localMtime) {
      return { restored: false, reason: 'stored snapshot is not newer than the local file' };
    }
    const body = await getObject(meta.key || KEY);
    if (!body || body.length === 0) return { restored: false, reason: 'stored snapshot is missing or empty, starting from the seed' };
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    const tmp = `${dbPath}.restore-${Date.now()}`;
    fs.writeFileSync(tmp, body);
    for (const suffix of ['-wal', '-shm']) {
      const sidecar = `${dbPath}${suffix}`;
      if (fs.existsSync(sidecar)) fs.rmSync(sidecar, { force: true });
    }
    fs.renameSync(tmp, dbPath);
    return { restored: true, reason: `restored snapshot from ${meta.updatedAt} (${meta.bytes} bytes)` };
  } catch (err) {
    return { restored: false, reason: `restore failed, starting from the seed: ${(err as Error).message}` };
  }
}

let lastSignature = '';
let seq = 0;

/**
 * With WAL enabled, a write can land in the -wal file without changing the main file's size,
 * so the change signal has to cover the sidecars as well.
 */
function signature(dbPath: string): string {
  const stamp = (file: string) => {
    try {
      const st = fs.statSync(file);
      return `${st.size}:${Math.round(st.mtimeMs)}`;
    } catch {
      return '0:0';
    }
  };
  return [stamp(dbPath), stamp(`${dbPath}-wal`), stamp(`${dbPath}-shm`)].join('|');
}

/** Snapshots the database consistently, then replaces the stored copy atomically. */
export async function pushSnapshot(dbPath: string): Promise<boolean> {
  if (!configured()) return false;
  if (!fs.existsSync(dbPath)) return false;
  const sig = signature(dbPath);
  if (sig === lastSignature) return false;
  const snapshotPath = `${dbPath}.snapshot-${Date.now()}`;
  try {
    const { DatabaseSync } = require('node:sqlite');
    const handle = new DatabaseSync(dbPath);
    try {
      handle.exec(`VACUUM INTO '${snapshotPath.replace(/'/g, "''")}'`);
    } finally {
      handle.close();
    }
    const bytes = fs.readFileSync(snapshotPath);
    const previous = readMeta(await getObject(META_KEY))?.key || null;
    seq += 1;
    // A new versioned key every time: the move can never collide with an existing object,
    // and the pointer in the meta file is only switched after the bytes are safely in place.
    const versionKey = `${KEY}.v${Date.now()}`;
    const tmpKey = `${KEY}.tmp-${process.pid}-${Date.now()}`;
    await putObject(tmpKey, bytes, 'application/octet-stream');
    await moveObject(tmpKey, versionKey);
    const meta: SnapshotMeta = { updatedAt: new Date().toISOString(), bytes: bytes.length, seq, key: versionKey };
    await putObject(META_KEY, Buffer.from(JSON.stringify(meta)), 'application/json');
    if (previous && previous !== versionKey) {
      await fetch(objectUrl(previous), { method: 'DELETE', headers: headers() }).catch(() => undefined);
    }
    lastSignature = sig;
    return true;
  } catch (err) {
    console.error(`[db-sync] snapshot failed: ${(err as Error).message}`);
    return false;
  } finally {
    if (fs.existsSync(snapshotPath)) fs.rmSync(snapshotPath, { force: true });
  }
}

/** Starts the periodic sync. Returns a stop function. */
export function startDbSync(dbPath: string): () => void {
  if (!configured()) return () => undefined;
  const everyMs = Math.max(5, env.dbSyncSeconds) * 1000;
  const timer = setInterval(() => {
    void pushSnapshot(dbPath);
  }, everyMs);
  timer.unref?.();
  return () => clearInterval(timer);
}
