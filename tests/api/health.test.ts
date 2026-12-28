import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { makeHarness } from '../helpers';
import { recordBootRestore } from '../../server/src/services/dbSync';

/**
 * A health check that can fail.
 *
 * The old one returned ok:true without touching anything, so it could not tell a working service
 * from one that booted on an empty or half-restored file. It now reads a real table, answers 503
 * when it cannot, and reports what the boot restore did - the field that would have explained the
 * disappearing account on day one.
 */
describe('health touches the database', () => {
  it('reports ok with a profile count and what the boot restore did', async () => {
    const { app } = makeHarness();
    recordBootRestore({ state: 'restored', reason: 'restored snapshot from a test' });
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.database).toBe('ok');
    // The seeded harness has profiles, so the count is a real read rather than a constant.
    expect(res.body.profiles).toBeGreaterThan(0);
    expect(res.body.restore.state).toBe('restored');
  });

  it('reports a first-boot seed as exactly that, not as a restore', async () => {
    const { app } = makeHarness();
    recordBootRestore({ state: 'seeded_first_boot', reason: 'no stored snapshot yet' });
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.restore.state).toBe('seeded_first_boot');
  });

  it('fails instead of saying ok when the database cannot be read', async () => {
    const { app, db } = makeHarness();
    // A database that cannot answer the query at all: the shape of a half-restored file.
    db.close();
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(503);
    expect(res.body.ok).toBe(false);
    expect(res.body.database).toBe('unreadable');
    expect(res.body.profiles).toBeNull();
  });
});
