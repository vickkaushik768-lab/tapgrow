import fs from 'node:fs';
import path from 'node:path';
import { env } from '../env';

/**
 * Keeps the SQLite file durable on a host whose disk is wiped on restart.
 *
 * The database itself is written by SQLite as usual; this module parks a snapshot in a PRIVATE
 * Supabase bucket and pulls it back at boot. Rules that keep that safe:
 *   1. The snapshot lives in DB_SYNC_BUCKET (private). The public storage bucket carries only
 *      images the product serves to browsers, never the database: it holds every email address
 *      and password hash in the product.
 *   2. A boot download only replaces the local file when the stored snapshot is genuinely newer.
 *   3. Every upload is written to a temporary key first and then moved into place, so a crash
 *      half-way through never leaves a truncated database as the thing the next boot downloads.
 *   4. Reads are cache-busted. A stale copy of the meta object would point a boot at an older
 *      snapshot than the one that exists, which silently rolls the product back.
 *   5. If the restore cannot complete, uploads stop for that instance instead of replacing a good
 *      stored snapshot with a freshly seeded database.
 *
 * The honest limitation: a crash between two syncs loses the writes since the last sync. The
 * interval is DB_SYNC_SECONDS (default 15), a sync runs immediately after a signup, and a final
 * sync runs on SIGTERM.
 */

const BUCKET = () => env.dbSyncBucket;
/** Where snapshots used to live, in the public image bucket. Only read for the one-time move. */
const LEGACY_BUCKET = () => env.supabaseStorageBucket;
const KEY = 'db/tapgrow.db';
const META_KEY = 'db/tapgrow.db.meta';

let snapshotBlocked = false;

function configured(): boolean {
  return Boolean(env.supabaseUrl && env.supabaseServiceRoleKey);
}

function headers(extra: Record<string, string> = {}): Record<string, string> {
  return { Authorization: `Bearer ${env.supabaseServiceRoleKey}`, ...extra };
}

function objectUrl(key: string, bucket: string = BUCKET()): string {
  return `${env.supabaseUrl}/storage/v1/object/${bucket}/${key}`;
}

/** A unique query string per read, so no cache can answer with an older copy of the object. */
function uncached(url: string): string {
  return `${url}${url.includes('?') ? '&' : '?'}cb=${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

async function putObject(key: string, body: Buffer, contentType: string): Promise<void> {
  const res = await fetch(objectUrl(key), {
    method: 'POST',
    headers: headers({ 'Content-Type': contentType, 'cache-control': 'no-store', 'x-upsert': 'true' }),
    body: new Uint8Array(body),
  });
  if (!res.ok) throw new Error(`upload ${key} failed (${res.status}): ${(await res.text()).slice(0, 160)}`);
}

async function getObject(key: string, bucket: string = BUCKET()): Promise<Buffer | null> {
  const res = await fetch(uncached(objectUrl(key, bucket)), { headers: headers() });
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

/** The snapshot bucket must exist and must be private; create it when it is missing. */
async function ensurePrivateBucket(): Promise<void> {
  const list = await fetch(`${env.supabaseUrl}/storage/v1/bucket`, { headers: headers() });
  if (!list.ok) throw new Error(`bucket list failed (${list.status})`);
  const buckets = (await list.json()) as { name: string; public?: boolean }[];
  const found = buckets.find((b) => b.name === BUCKET());
  if (found) {
    if (found.public) throw new Error(`bucket ${BUCKET()} is public; the database snapshot must not be world-readable`);
    return;
  }
  const create = await fetch(`${env.supabaseUrl}/storage/v1/bucket`, {
    method: 'POST',
    headers: headers({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ id: BUCKET(), name: BUCKET(), public: false }),
  });
  if (!create.ok && create.status !== 409) throw new Error(`create bucket ${BUCKET()} failed (${create.status})`);
  console.log(`[db-sync] created private bucket ${BUCKET()}`);
}

/** One-time move: a snapshot left in the public image bucket is copied into the private one. */
async function migrateLegacySnapshot(): Promise<string | null> {
  if (LEGACY_BUCKET() === BUCKET()) return null;
  if (await getObject(META_KEY)) return null;
  const legacy = readMeta(await getObject(META_KEY, LEGACY_BUCKET()));
  if (!legacy) return null;
  const body = await getObject(legacy.key || KEY, LEGACY_BUCKET());
  if (!body || body.length === 0) return null;
  const versionKey = `${KEY}.v${Date.now()}`;
  await putObject(versionKey, body, 'application/octet-stream');
  const meta: SnapshotMeta = { updatedAt: legacy.updatedAt, bytes: body.length, seq: 1, key: versionKey };
  await putObject(META_KEY, Buffer.from(JSON.stringify(meta)), 'application/json');
  return `moved the stored snapshot (${legacy.updatedAt}) out of the public bucket into ${BUCKET()}`;
}

/** Removes the old world-readable copy once the private one has been restored from. */
async function purgeLegacyPublicSnapshot(): Promise<void> {
  if (LEGACY_BUCKET() === BUCKET()) return;
  try {
    const list = await fetch(`${env.supabaseUrl}/storage/v1/object/list/${LEGACY_BUCKET()}`, {
      method: 'POST',
      headers: headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ prefix: 'db', limit: 100 }),
    });
    if (!list.ok) {
      console.error(`[db-sync] could not list the old public snapshot (${list.status}); delete it by hand`);
      return;
    }
    const rows = (await list.json()) as { name: string }[];
    let removed = 0;
    for (const row of rows) {
      const res = await fetch(objectUrl(`db/${row.name}`, LEGACY_BUCKET()), { method: 'DELETE', headers: headers() });
      if (res.ok) removed += 1;
      else console.error(`[db-sync] could not delete public db/${row.name} (${res.status})`);
    }
    if (removed) console.log(`[db-sync] removed ${removed} database object(s) from the public bucket`);
  } catch (err) {
    console.error(`[db-sync] public snapshot cleanup failed: ${(err as Error).message}`);
  }
}

/**
 * Restores the stored snapshot into dbPath when it is newer than what is on disk.
 *
 * `fatal` means the instance must not serve: either a stored snapshot exists and could not be
 * restored, or storage could not be reached well enough to know whether one exists. Booting on a
 * freshly seeded database in that state would tell every existing account that it does not exist,
 * so the process exits instead and the host retries the boot. A first boot with no stored snapshot
 * is not fatal: there is nothing to lose, and seeding is the correct outcome.
 */
export async function restoreDatabase(
  dbPath: string,
): Promise<{ restored: boolean; reason: string; fatal?: boolean }> {
  if (!configured()) return { restored: false, reason: 'storage is not configured, starting from the local file or the seed' };
  let lastError: Error | null = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      await ensurePrivateBucket();
      const migrated = await migrateLegacySnapshot();
      if (migrated) console.log(`[db-sync] ${migrated}`);
      const meta = readMeta(await getObject(META_KEY));
      if (!meta) {
        return {
          restored: false,
          reason: 'no stored snapshot yet, starting from the seed (first boot for this bucket)',
        };
      }
      const localMtime = fs.existsSync(dbPath) ? fs.statSync(dbPath).mtimeMs : 0;
      const remoteTime = new Date(meta.updatedAt).getTime();
      if (!Number.isFinite(remoteTime) || remoteTime <= localMtime) {
        return { restored: false, reason: 'stored snapshot is not newer than the local file' };
      }
      const body = await getObject(meta.key || KEY);
      if (!body || body.length === 0) {
        return { restored: false, reason: 'stored snapshot is missing or empty, starting from the seed' };
      }
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
      const tmp = `${dbPath}.restore-${Date.now()}`;
      fs.writeFileSync(tmp, body);
      for (const suffix of ['-wal', '-shm']) {
        const sidecar = `${dbPath}${suffix}`;
        if (fs.existsSync(sidecar)) fs.rmSync(sidecar, { force: true });
      }
      fs.renameSync(tmp, dbPath);
      await purgeLegacyPublicSnapshot();
      // A restore that worked means the stored copy is good again, so uploads resume.
      snapshotBlocked = false;
      return { restored: true, reason: `restored snapshot from ${meta.updatedAt} (${meta.bytes} bytes) out of ${BUCKET()}` };
    } catch (err) {
      lastError = err as Error;
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
    }
  }
  // A stored snapshot exists (or storage could not be reached to rule one out) and the restore did
  // not happen. Serving a seeded database here would report every real account as missing, so the
  // caller must fail the boot instead: a visible restart loop is recoverable, silent data loss is not.
  snapshotBlocked = true;
  return {
    restored: false,
    fatal: true,
    reason: `a stored snapshot could not be restored after 3 attempts, so the boot is failing rather than serving a seeded database: ${lastError?.message ?? 'unknown error'}`,
  };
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

/** When the current run of snapshot failures began, or null while snapshots are landing. */
let storageDownSince: number | null = null;
let outageReported = false;

/** How long snapshots have been failing without a single success in between. */
export function snapshotOutageMs(now: number = Date.now()): number {
  return storageDownSince === null ? 0 : now - storageDownSince;
}

/**
 * Whether new signups must be refused because nothing written now would survive a restart.
 *
 * A retry inside one process is eventual durability, not a guarantee: it dies with the instance.
 * So past the bound, signups stop rather than accept an account that a restart would lose, while
 * existing accounts and sessions keep working. Logged once per outage, not once per request.
 */
export function signupStorageUnavailable(): boolean {
  if (snapshotOutageMs() < env.dbSyncSignupOutageMs) return false;
  if (!outageReported) {
    outageReported = true;
    console.error(
      `[db-sync] storage has not accepted a snapshot for ${Math.round(snapshotOutageMs() / 1000)}s: refusing new signups until it does. Existing accounts and sessions are unaffected.`,
    );
  }
  return true;
}

/** Snapshots the database consistently, then replaces the stored copy atomically. */
export async function pushSnapshot(dbPath: string): Promise<boolean> {
  if (!configured()) return false;
  if (snapshotBlocked) return false;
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
    storageDownSince = null;
    outageReported = false;
    return true;
  } catch (err) {
    // Continuous failure is tracked, not just logged: past the bound, a signup we cannot store is
    // a signup we should not accept, so the register route asks this before creating an account.
    if (storageDownSince === null) storageDownSince = Date.now();
    console.error(`[db-sync] snapshot failed: ${(err as Error).message}`);
    return false;
  } finally {
    if (fs.existsSync(snapshotPath)) fs.rmSync(snapshotPath, { force: true });
  }
}

let inFlight: Promise<boolean> | null = null;
let pending = false;

/**
 * Runs a snapshot in the background, coalesced: at most one snapshot is in flight and one more
 * runs after it. Without this, a burst of writes (a signup, then ten customers in a minute) would
 * start a concurrent VACUUM INTO and upload for each one, which is slow, races on the meta
 * pointer, and on a free host is exactly the traffic that gets throttled.
 *
 * The caller is never blocked: this returns immediately.
 */
export function pushSnapshotSoon(dbPath: string = env.databasePath): void {
  if (inFlight) {
    pending = true;
    return;
  }
  inFlight = pushSnapshot(dbPath).finally(() => {
    inFlight = null;
    if (pending) {
      pending = false;
      pushSnapshotSoon(dbPath);
    }
  });
}

/** Runs a snapshot now, in the background. Used right after a capture. */
export function pushSnapshotNow(dbPath: string = env.databasePath): void {
  pushSnapshotSoon(dbPath);
}

/**
 * Waits for a snapshot that includes the write which just happened.
 *
 * Used where the response must mean "durable". A signup answers 201 only after the snapshot
 * holding the new account is stored: a restart between the insert and the next sync would
 * otherwise lose the account, and the person's next sign-in would be told their password is
 * wrong. The wait is bounded so a slow or unavailable snapshot store cannot hold up the
 * response, and the periodic sync still retries the write.
 */
export async function pushSnapshotNowAndWait(
  dbPath: string = env.databasePath,
  timeoutMs = 8000,
): Promise<boolean> {
  // A snapshot already running may have started before this write, so let it finish and then
  // take one that is guaranteed to include it.
  if (inFlight) {
    try {
      await inFlight;
    } catch {
      /* pushSnapshot reports its own failures and never rejects */
    }
  }
  const run = pushSnapshot(dbPath);
  inFlight = run.finally(() => {
    inFlight = null;
    if (pending) {
      pending = false;
      pushSnapshotSoon(dbPath);
    }
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const bounded = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });
  try {
    return await Promise.race([run, bounded]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Keeps trying to snapshot until one lands.
 *
 * Used when a write must not be lost and the store did not answer in time - a signup whose account
 * is already created and whose session already works. Because a snapshot is the whole database
 * file, any later successful snapshot makes that write durable too, so the retry closes the gap as
 * long as storage comes back rather than staying down. It stops the moment a snapshot succeeds, and
 * the caller can stop it; nothing here runs forever by accident.
 */
export function retrySnapshotUntilStored(
  dbPath: string = env.databasePath,
  context: { reason: string; profileId?: string } = { reason: 'unspecified' },
  options: { baseDelayMs?: number; maxDelayMs?: number } = {},
): { done: Promise<boolean>; stop: () => void; attempts: () => number } {
  const base = options.baseDelayMs ?? env.dbSyncRetryBaseMs;
  const max = options.maxDelayMs ?? 60_000;
  let stopped = false;
  let attempt = 0;
  let resolveDone: (value: boolean) => void = () => undefined;
  const done = new Promise<boolean>((resolve) => {
    resolveDone = resolve;
  });

  if (!configured()) {
    resolveDone(false);
    return { done, stop: () => undefined, attempts: () => 0 };
  }

  const label = context.profileId ? `${context.reason} ${context.profileId}` : context.reason;
  const run = async () => {
    let delay = base;
    while (!stopped) {
      attempt += 1;
      const stored = await pushSnapshotNowAndWait(dbPath, 30_000);
      if (stored) {
        console.log(`[db-sync] snapshot for ${label} landed on attempt ${attempt}`);
        resolveDone(true);
        return;
      }
      if (stopped) break;
      // Error level on purpose: until this succeeds the write exists only on this instance's disk.
      // The account id is the useful identifier; no secret goes in the log.
      console.error(`[db-sync] snapshot attempt ${attempt} for ${label} did not land; retrying in ${delay}ms`);
      await new Promise((resolve) => setTimeout(resolve, delay));
      delay = Math.min(max, delay * 2);
    }
    resolveDone(false);
  };
  void run();
  return { done, stop: () => { stopped = true; }, attempts: () => attempt };
}

/** Starts the periodic sync. Returns a stop function. */
export function startDbSync(dbPath: string): () => void {
  if (!configured()) return () => undefined;
  const everyMs = Math.max(5, env.dbSyncSeconds) * 1000;
  const timer = setInterval(() => {
    // Same path as the immediate pushes, so the timer can never race a capture's snapshot.
    pushSnapshotSoon(dbPath);
  }, everyMs);
  timer.unref?.();
  return () => clearInterval(timer);
}
