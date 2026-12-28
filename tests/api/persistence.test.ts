import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { env } from '../../server/src/env';
import { openDb } from '../../server/src/db';
import { runMigrations } from '../../server/src/db/migrate';
import { seedDemo } from '../../server/src/db/seed';
import { createApp } from '../../server/src/app';
import { pushSnapshotNowAndWait, restoreDatabase, retrySnapshotUntilStored } from '../../server/src/services/dbSync';
import { TEST_PASSWORD } from '../helpers';

/**
 * The account outlives the instance.
 *
 * This is the bug a real owner hit: he created an account, closed the app, came back and signed
 * in, and was told the password was wrong. The row was not there any more, because the database
 * lived only on the host's disk and a restart wiped it. The product keeps the SQLite file in a
 * private storage bucket and restores it at boot; this test walks that path end to end - sign up
 * on one instance, throw the instance away, restore into a fresh database, sign in - with the
 * object store faked in memory so no network is involved.
 */

type FakeResponse = {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
  text: () => Promise<string>;
  arrayBuffer: () => Promise<ArrayBuffer>;
};

function reply(status: number, body: unknown): FakeResponse {
  return {
    ok: status < 400,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
    arrayBuffer: async () => new TextEncoder().encode(JSON.stringify(body)).buffer as unknown as ArrayBuffer,
  };
}

const objects = new Map<string, Buffer>();

/**
 * A store that is not instant. With an object store that answers in a microtask, a background
 * snapshot can finish before the next `await` and hide the bug: the response would look durable by
 * luck. A real bucket takes tens of milliseconds, so the fake takes some too, and then "the account
 * is stored when the response lands" is a property the test can actually see.
 */
const PUT_DELAY_MS = 120;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Simulates storage that is reachable for writes but refuses reads. */
let failReads = false;
/** Simulates storage that is refusing every write, as during an outage. */
let failWrites = false;
/** How many of the next writes fail; used to make a snapshot fail and then succeed. */
let failPuts = 0;
/** Every object write attempted, so a test can see that retries stopped. */
let putCount = 0;
/** Simulates storage that accepts the connection and never answers. */
let hangWrites = false;

async function fakeFetch(input: unknown, init: { method?: string; body?: unknown } = {}): Promise<FakeResponse> {
  const url = new URL(typeof input === 'string' ? input : String(input));
  const method = (init.method || 'GET').toUpperCase();
  const objectPath = '/storage/v1/object/';

  if (url.pathname === '/storage/v1/bucket') {
    return Promise.resolve(
      method === 'GET' ? reply(200, [{ name: env.dbSyncBucket, public: false }]) : reply(200, {}),
    );
  }
  if (url.pathname === '/storage/v1/object/move') {
    const body = JSON.parse(String(init.body)) as { bucketId: string; sourceKey: string; destinationKey: string };
    const bytes = objects.get(`${body.bucketId}/${body.sourceKey}`);
    if (!bytes) return Promise.resolve(reply(400, { message: 'not found' }));
    objects.set(`${body.bucketId}/${body.destinationKey}`, bytes);
    objects.delete(`${body.bucketId}/${body.sourceKey}`);
    return Promise.resolve(reply(200, {}));
  }
  if (url.pathname.startsWith('/storage/v1/object/list/')) return Promise.resolve(reply(200, []));
  if (url.pathname.startsWith(objectPath)) {
    const key = url.pathname.slice(objectPath.length);
    if (method === 'POST') {
      putCount += 1;
      if (hangWrites) return new Promise<FakeResponse>(() => undefined);
      if (failWrites || failPuts > 0) {
        if (failPuts > 0) failPuts -= 1;
        return reply(500, { message: 'storage unavailable' });
      }
      await sleep(PUT_DELAY_MS);
      objects.set(key, Buffer.from(init.body as Uint8Array));
      return reply(200, {});
    }
    if (method === 'DELETE') {
      objects.delete(key);
      return Promise.resolve(reply(200, {}));
    }
    if (failReads) return reply(500, { message: 'storage unavailable' });
    const found = objects.get(key);
    if (!found) return reply(404, { message: 'missing' });
    return Promise.resolve({
      ok: true,
      status: 200,
      json: async () => JSON.parse(found.toString('utf8')),
      text: async () => found.toString('utf8'),
      arrayBuffer: async () => found.buffer.slice(found.byteOffset, found.byteOffset + found.byteLength) as ArrayBuffer,
    });
  }
  return Promise.resolve(reply(404, { message: `unhandled ${method} ${url.pathname}` }));
}

describe('an account survives the instance that created it, when the snapshot lands', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tapgrow-persist-'));
  const firstInstance = path.join(dir, 'first.db');
  const secondInstance = path.join(dir, 'second.db');
  const email = 'survives-restart@example.com';

  beforeAll(() => {
    env.supabaseUrl = 'https://storage.invalid';
    env.supabaseServiceRoleKey = 'test-service-role-key';
    env.dbSyncBucket = 'tapgrow-private';
    env.supabaseStorageBucket = 'business-logos';
    env.databasePath = firstInstance;
    vi.stubGlobal('fetch', vi.fn(fakeFetch));
  });

  afterAll(() => {
    vi.unstubAllGlobals();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('signs up on one instance, restores into a fresh one, and signs in', async () => {
    // The instance the person signed up on.
    const first = openDb(firstInstance);
    runMigrations(first);
    seedDemo(first, { adminPassword: 'test-admin-password-1' });
    const signedUp = await request(createApp(first))
      .post('/api/auth/register')
      .send({ email, password: TEST_PASSWORD, fullName: 'Survives Restart' });
    expect(signedUp.status).toBe(201);
    // The response is the promise that the account is stored, not just written to local disk.
    // With a store that takes 120ms a write, this only holds if register waited for the snapshot.
    expect(objects.size).toBeGreaterThan(0);
    expect([...objects.keys()].some((key) => key.endsWith('.meta'))).toBe(true);
    first.close();

    // A restart: the container's disk is gone and only the stored snapshot is left.
    expect(fs.existsSync(secondInstance)).toBe(false);
    const restored = await restoreDatabase(secondInstance);
    expect(restored.restored).toBe(true);
    expect(restored.reason).toContain('restored snapshot from');

    // The new instance, signed in with the same credentials the person typed.
    const second = openDb(secondInstance);
    const fresh = request(createApp(second));
    const login = await fresh.post('/api/auth/login').send({ email, password: TEST_PASSWORD });
    expect(login.status).toBe(200);
    expect(login.body.user.email).toBe(email);
    second.close();
  });
});

describe('a boot that cannot read the stored snapshot', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tapgrow-fatal-'));
  const dbPath = path.join(dir, 'fresh.db');

  beforeAll(() => {
    env.supabaseUrl = 'https://storage.invalid';
    env.supabaseServiceRoleKey = 'test-service-role-key';
    env.dbSyncBucket = 'tapgrow-private';
    env.databasePath = dbPath;
    vi.stubGlobal('fetch', vi.fn(fakeFetch));
    objects.set(
      'tapgrow-private/db/tapgrow.db.meta',
      Buffer.from(JSON.stringify({ updatedAt: new Date().toISOString(), bytes: 4096, seq: 1, key: 'db/tapgrow.db.v1' })),
    );
  });

  afterAll(async () => {
    failReads = false;
    // The failed boot paused uploads on purpose; a restore that works resumes them, so a later
    // test starts from the same state a healthy instance would.
    await restoreDatabase(path.join(dir, 'unblock.db'));
    vi.unstubAllGlobals();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('fails the boot instead of serving a freshly seeded database', async () => {
    // A stored snapshot exists, so every real account is in it. If the boot served the seed
    // instead, every one of those people would be told their account does not exist.
    failReads = true;
    const result = await restoreDatabase(dbPath);
    failReads = false;
    expect(result.restored).toBe(false);
    expect(result.fatal).toBe(true);
    expect(result.reason).toContain('failing');
    expect(fs.existsSync(dbPath)).toBe(false);
  }, 30000);
});

describe('the admin password follows the configured value', () => {
  it('rotating ADMIN_PASSWORD updates the stored hash', async () => {
    const db = openDb(':memory:');
    runMigrations(db);
    seedDemo(db, { adminPassword: 'first-operator-password' });
    // The next boot, with the value changed in the host's dashboard.
    seedDemo(db, { adminPassword: 'second-operator-password' });
    const app = request(createApp(db));
    const withNew = await app.post('/api/auth/login').send({ email: 'admin@tapgrow.local', password: 'second-operator-password' });
    expect(withNew.status).toBe(200);
    expect(withNew.body.user.role).toBe('admin');
    const withOld = await app.post('/api/auth/login').send({ email: 'admin@tapgrow.local', password: 'first-operator-password' });
    expect(withOld.status).toBe(401);
    db.close();
  });
});

const waitFor = async (condition: () => boolean, timeoutMs = 5000) => {
  const started = Date.now();
  while (!condition()) {
    if (Date.now() - started > timeoutMs) throw new Error('timed out waiting for the condition');
    await sleep(20);
  }
};

describe('when the snapshot store is failing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tapgrow-retry-'));

  beforeAll(() => {
    env.supabaseUrl = 'https://storage.invalid';
    env.supabaseServiceRoleKey = 'test-service-role-key';
    env.dbSyncBucket = 'tapgrow-private';
    vi.stubGlobal('fetch', vi.fn(fakeFetch));
    env.dbSyncRetryBaseMs = 20;
  });

  afterAll(() => {
    failWrites = false;
    failPuts = 0;
    env.dbSyncRetryBaseMs = 2000;
    env.dbSyncSignupOutageMs = 120000;
    vi.unstubAllGlobals();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('keeps the account when a snapshot fails at first and then lands, with no error to the person', async () => {
    const dbPath = path.join(dir, 'retry.db');
    env.databasePath = dbPath;
    failPuts = 1;
    const first = openDb(dbPath);
    runMigrations(first);
    seedDemo(first, { adminPassword: 'test-admin-password-1' });
    const res = await request(createApp(first)).post('/api/auth/register').send({
      email: 'retry-person@example.com',
      password: TEST_PASSWORD,
      fullName: 'Retry Person',
    });
    // No error to the person: the account exists and the session works, so 201 is the honest answer.
    expect(res.status).toBe(201);
    first.close();

    // The background retry closes the gap on its own: the stored snapshot is replaced, and a fresh
    // instance restored from it sees the account.
    const metaKey = 'tapgrow-private/db/tapgrow.db.meta';
    const before = JSON.parse(objects.get(metaKey)?.toString() || '{}').updatedAt as string | undefined;
    await waitFor(() => {
      const meta = JSON.parse(objects.get(metaKey)?.toString() || '{}');
      return Boolean(meta.updatedAt) && meta.updatedAt !== before;
    });
    const fresh = path.join(dir, 'retry-fresh.db');
    const restored = await restoreDatabase(fresh);
    expect(restored.restored).toBe(true);
    const second = openDb(fresh);
    const login = await request(createApp(second)).post('/api/auth/login').send({
      email: 'retry-person@example.com',
      password: TEST_PASSWORD,
    });
    expect(login.status).toBe(200);
    second.close();
  });

  it('stops retrying once a snapshot lands', async () => {
    const dbPath = path.join(dir, 'stop.db');
    env.databasePath = dbPath;
    const first = openDb(dbPath);
    runMigrations(first);
    seedDemo(first, { adminPassword: 'test-admin-password-1' });
    // Storage is down for the first attempt only, then comes back.
    failWrites = true;
    const handle = retrySnapshotUntilStored(dbPath, { reason: 'test' }, { baseDelayMs: 20 });
    await waitFor(() => handle.attempts() >= 2, 3000);
    failWrites = false;
    expect(await handle.done).toBe(true);
    const settled = handle.attempts();
    expect(settled).toBeGreaterThan(1);
    await sleep(250);
    // A loop that kept going would have counted more attempts by now.
    expect(handle.attempts()).toBe(settled);
    first.close();
  });

  it('refuses new signups past the outage bound and lets an existing account sign in', async () => {
    const dbPath = path.join(dir, 'outage.db');
    env.databasePath = dbPath;
    env.dbSyncSignupOutageMs = 150;
    const first = openDb(dbPath);
    runMigrations(first);
    seedDemo(first, { adminPassword: 'test-admin-password-1' });
    const app = createApp(first);

    const before = await request(app).post('/api/auth/register').send({
      email: 'before-outage@example.com',
      password: TEST_PASSWORD,
      fullName: 'Before Outage',
    });
    expect(before.status).toBe(201);

    // Storage stops accepting writes. Inside the bound a signup is still accepted with a retry.
    failWrites = true;
    const during = await request(app).post('/api/auth/register').send({
      email: 'during-outage@example.com',
      password: TEST_PASSWORD,
      fullName: 'During Outage',
    });
    expect(during.status).toBe(201);

    await sleep(250);
    const after = await request(app).post('/api/auth/register').send({
      email: 'after-outage@example.com',
      password: TEST_PASSWORD,
      fullName: 'After Outage',
    });
    expect(after.status).toBe(503);
    expect(String(after.body?.error?.message || '')).toContain('cannot save new accounts');
    // Refused, not created: there is no half-made account to trip over later.
    expect(first.get('SELECT id FROM profiles WHERE email = ?', ['after-outage@example.com'])).toBeUndefined();

    // Existing accounts keep working while signups are refused.
    const existing = await request(app).post('/api/auth/login').send({
      email: 'before-outage@example.com',
      password: TEST_PASSWORD,
    });
    expect(existing.status).toBe(200);

    // Back to healthy: a snapshot that lands clears the outage for whatever runs next.
    failWrites = false;
    expect(await pushSnapshotNowAndWait(dbPath, 5000)).toBe(true);
    first.close();
  });
});

describe('when the snapshot store hangs instead of failing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tapgrow-hang-'));

  beforeAll(() => {
    env.supabaseUrl = 'https://storage.invalid';
    env.supabaseServiceRoleKey = 'test-service-role-key';
    env.dbSyncBucket = 'tapgrow-private';
    vi.stubGlobal('fetch', vi.fn(fakeFetch));
    env.dbSyncRetryBaseMs = 20;
    env.dbSyncSignupOutageMs = 150;
  });

  afterAll(() => {
    hangWrites = false;
    env.dbSyncRetryBaseMs = 2000;
    env.dbSyncSignupOutageMs = 120000;
    vi.unstubAllGlobals();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('refuses signups once a hung store has run past the bound', async () => {
    const dbPath = path.join(dir, 'hang.db');
    env.databasePath = dbPath;
    const first = openDb(dbPath);
    runMigrations(first);
    seedDemo(first, { adminPassword: 'test-admin-password-1' });
    const app = createApp(first);

    // Start from a healthy state: one snapshot that lands clears any outage left by an earlier
    // test, so the gate below is tripped by this test's hang and not by stale state.
    expect(await pushSnapshotNowAndWait(dbPath, 5000)).toBe(true);

    // The store takes the request and never answers. Nothing rejects, so only the deadline inside
    // the storage call can notice, which is exactly the case that used to leave the gate open.
    hangWrites = true;
    const started = Date.now();
    const firstSignup = await request(app).post('/api/auth/register').send({
      email: 'hang-one@example.com',
      password: TEST_PASSWORD,
      fullName: 'Hang One',
    });
    expect(firstSignup.status).toBe(201);
    // It answered after the bounded wait gave up, not immediately.
    expect(Date.now() - started).toBeGreaterThan(7000);

    // The hung attempt counts as an outage, so past the bound new signups stop.
    await sleep(400);
    const secondSignup = await request(app).post('/api/auth/register').send({
      email: 'hang-two@example.com',
      password: TEST_PASSWORD,
      fullName: 'Hang Two',
    });
    expect(secondSignup.status).toBe(503);
    expect(String(secondSignup.body?.error?.message || '')).toContain('cannot save new accounts');
    expect(first.get('SELECT id FROM profiles WHERE email = ?', ['hang-two@example.com'])).toBeUndefined();

    // Existing accounts keep working.
    const signIn = await request(app).post('/api/auth/login').send({ email: 'hang-one@example.com', password: TEST_PASSWORD });
    expect(signIn.status).toBe(200);

    hangWrites = false;
    first.close();
  }, 40000);
});
