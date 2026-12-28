import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../server/src/app';
import { openDb, type Db } from '../server/src/db';
import { runMigrations } from '../server/src/db/migrate';
import { seedDemo } from '../server/src/db/seed';
import { randomBytes } from 'node:crypto';

/**
 * Test accounts live only inside a throwaway in-memory database, but the values are still generated
 * rather than written into the tree: a literal password in a public repository is a pattern worth
 * not having, whatever it opens. Override with TG_TEST_PASSWORD / TG_TEST_ADMIN_PASSWORD if a run
 * needs a fixed value.
 */
const generated = (prefix: string) => `${prefix}-${randomBytes(12).toString('hex')}`;
export const TEST_PASSWORD = process.env.TG_TEST_PASSWORD || generated('TestOwner');
export const TEST_NEW_PASSWORD = `${TEST_PASSWORD}-rotated`;
const ADMIN_PASSWORD = process.env.TG_TEST_ADMIN_PASSWORD || generated('TestAdmin');

export interface Harness {
  app: Express;
  db: Db;
  agent: request.SuperAgentTest;
}

export function makeHarness(): Harness {
  const db = openDb(':memory:');
  runMigrations(db);
  seedDemo(db, { adminPassword: ADMIN_PASSWORD });
  const app = createApp(db);
  return { app, db, agent: request.agent(app) as unknown as request.SuperAgentTest };
}

export const ADMIN = { email: 'admin@tapgrow.local', password: ADMIN_PASSWORD };

export async function registerUser(agent: request.SuperAgentTest, email: string, password = TEST_PASSWORD) {
  const res = await agent.post('/api/auth/register').send({ email, password, fullName: 'Test Owner' });
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.user as { id: string; email: string };
}

export async function createBusiness(agent: request.SuperAgentTest, name = 'Royal Cafe Test') {
  const res = await agent.post('/api/businesses').send({
    name,
    category: 'cafe',
    description: 'A test cafe.',
    instagramUrl: 'https://instagram.com/example',
    googleReviewUrl: 'https://g.page/r/example/review',
    whatsappNumber: '919876500123',
  });
  if (res.status !== 201) throw new Error(`business failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}
