import { beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createBusiness, makeHarness, registerUser, type Harness } from '../helpers';
import { openDb, type Db } from '../../server/src/db';
import { migrationsDir, runMigrations } from '../../server/src/db/migrate';
import { nowIso } from '../../server/src/lib/ids';
import { captureCustomer } from '../../server/src/services/customers';

/**
 * The migration runner must be able to bring an OLD database up to date.
 *
 * This exists because a migration that has already run somewhere is skipped by filename, so editing
 * one in place silently leaves that database without the new column while the code inserts into it.
 * A fresh-database test can never catch that, so this one builds the older schema first.
 */

function applyFile(db: Db, dir: string, file: string) {
  const sql = fs.readFileSync(path.join(dir, file), 'utf8');
  for (const statement of sql.split(/;\s*\n/).map((s) => s.trim()).filter(Boolean)) db.exec(`${statement};`);
  db.run('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)', [file, nowIso()]);
}

let h: Harness;
beforeEach(() => {
  h = makeHarness();
});

describe('migrations', () => {
  it('is a no-op the second time', () => {
    const applied = runMigrations(h.db);
    expect(applied).toEqual([]);
  });

  it('upgrades a database that stopped at the first customers migration', async () => {
    const db = openDb(':memory:');
    const dir = migrationsDir('sqlite');
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
    const upTo = files.filter((file) => file <= '0009_customers.sql');

    db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL);');
    for (const file of upTo) applyFile(db, dir, file);

    // The old shape really is the old shape.
    const columns = db.all('PRAGMA table_info(customer_consents)').map((row) => row.name);
    expect(columns).not.toContain('notice_text');
    expect(db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'customer_withdrawals'")).toBeUndefined();

    const applied = runMigrations(db);
    expect(applied).toContain('0010_consent_evidence_and_withdrawals.sql');
    expect(applied).toContain('0011_business_menu_images.sql');
    expect(applied).toContain('0012_capture_offers.sql');

    const after = db.all('PRAGMA table_info(customer_consents)').map((row) => row.name);
    expect(after).toContain('notice_text');
    expect(after).toContain('offer_text');
    expect(after).toContain('offer_percent');
    expect(db.all('PRAGMA table_info(customers)').map((row) => row.name)).toContain('offer_code');
    expect(db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'customer_withdrawals'")).toBeTruthy();

    // And a capture on the upgraded database works: this is the 500 that editing 0009 in place
    // would have caused on every page.
    const now = nowIso();
    db.run(
      `INSERT INTO profiles (id, email, full_name, role, email_verified, created_at, updated_at)
       VALUES ('p1', 'owner@example.com', 'Owner', 'user', 1, ?, ?)`,
      [now, now],
    );
    db.run(
      `INSERT INTO businesses (id, owner_id, name, slug, category, status, published, created_at, updated_at)
       VALUES ('b1', 'p1', 'Old Cafe', 'old-cafe', 'cafe', 'active', 1, ?, ?)`,
      [now, now],
    );
    const captured = captureCustomer(db, {
      businessId: 'b1',
      landingSlug: 'old-cafe',
      scanId: null,
      fullName: 'Asha Devi',
      phone: '9876543210',
      birthMonth: 6,
      birthDay: 6,
      consent: { whatsapp: true },
      ipHash: 'test',
      userAgent: 'test',
    });
    expect(captured.marketingEligible).toBe(true);
    const evidence = db.get('SELECT * FROM customer_consents WHERE customer_id = ?', [captured.customerId]) as any;
    expect(evidence.notice_text).toBeTruthy();
    db.close();
  });

  it('adds the capture offer to a database that already holds customers', () => {
    // The live shape as it stands today: everything up to the menu photos, with real rows in it.
    // This is the upgrade that has to work in production, not the one from an empty database.
    const db = openDb(':memory:');
    const dir = migrationsDir('sqlite');
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
    db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL);');
    for (const file of files.filter((f) => f <= '0011_business_menu_images.sql')) applyFile(db, dir, file);

    const now = nowIso();
    db.run(
      `INSERT INTO profiles (id, email, full_name, role, email_verified, created_at, updated_at)
       VALUES ('p1', 'owner@example.com', 'Owner', 'user', 1, ?, ?)`,
      [now, now],
    );
    db.run(
      `INSERT INTO businesses (id, owner_id, name, slug, category, status, published, created_at, updated_at)
       VALUES ('b1', 'p1', 'Old Cafe', 'old-cafe', 'cafe', 'active', 1, ?, ?)`,
      [now, now],
    );

    expect(runMigrations(db)).toContain('0012_capture_offers.sql');

    // The offer is off for the business that was already there: no backfill, no surprise discount.
    const business = db.get('SELECT * FROM businesses WHERE id = ?', ['b1']) as any;
    expect(Number(business.capture_offer_enabled)).toBe(0);

    // And a capture on the upgraded database writes the offer columns, which is the insert that
    // editing an earlier migration in place would have broken.
    const captured = captureCustomer(db, {
      businessId: 'b1',
      landingSlug: 'old-cafe',
      scanId: null,
      fullName: 'Asha Devi',
      phone: '9876543210',
      birthMonth: 6,
      birthDay: 6,
      consent: { whatsapp: true },
      offer: { percent: 25, headline: '25% off your next order', text: 'Old Cafe gives you 25% off your next order.' },
      ipHash: 'test',
      userAgent: 'test',
    });
    expect(captured.offer?.percent).toBe(25);
    const evidence = db.get('SELECT * FROM customer_consents WHERE customer_id = ?', [captured.customerId]) as any;
    expect(evidence.offer_text).toContain('25% off');
    expect(evidence.offer_percent).toBe(25);
    expect(db.get('SELECT offer_code FROM customers WHERE id = ?', [captured.customerId])).toBeTruthy();
    db.close();
  });

  it('keeps the applied list stable when run twice on the upgraded database', () => {
    const db = openDb(':memory:');
    const dir = migrationsDir('sqlite');
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
    db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL);');
    for (const file of files.filter((f) => f <= '0009_customers.sql')) applyFile(db, dir, file);
    expect(runMigrations(db).length).toBeGreaterThan(0);
    expect(runMigrations(db)).toEqual([]);
    db.close();
  });
});
