import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { makeHarness, registerUser, TEST_PASSWORD, TEST_NEW_PASSWORD, type Harness } from '../helpers';

/**
 * The session a request carries.
 *
 * A browser sends the cookie. The Android shell sends the same token in an Authorization header,
 * because its WebView does not reliably write its cookie jar to disk before Android kills the
 * process, so a cold start would land on the sign-in screen. Both routes go through the same
 * session row, the same expiry and the same revoked flag, so every permission check downstream is
 * unchanged. These tests are the proof that the header path is not a second, weaker way in.
 */

let h: Harness;
let seq = 0;

beforeEach(() => {
  h = makeHarness();
});

async function signedIn() {
  seq += 1;
  const email = `session${seq}@example.com`;
  const res = await h.agent.post('/api/auth/register').send({ email, password: TEST_PASSWORD, fullName: 'Test Owner' });
  expect(res.status).toBe(201);
  return { email, token: res.body.token as string };
}

describe('session token', () => {
  it('hands the token back at sign-in and accepts it on its own', async () => {
    const { token, email } = await signedIn();
    expect(typeof token).toBe('string');
    expect(token.length).toBeGreaterThan(20);

    // A fresh client with no cookie jar at all: the header is the only credential.
    const bare = request(h.app);
    const me = await bare.get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(email);
  });

  it('refuses a bad token', async () => {
    await signedIn();
    const bare = request(h.app);
    const me = await bare.get('/api/auth/me').set('Authorization', 'Bearer not-a-real-token-at-all');
    expect(me.body.user ?? null).toBeNull();
    // and a route that needs a session says so
    const guarded = await bare.get('/api/businesses').set('Authorization', 'Bearer not-a-real-token-at-all');
    expect(guarded.status).toBe(401);
  });

  it('still signs in with the cookie alone when no header is sent', async () => {
    const { email } = await signedIn();
    const me = await h.agent.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(email);
  });

  it('applies the same permission checks to the header as to the cookie', async () => {
    const { token } = await signedIn();
    // Signed in with the header, but a business that does not exist: the tenant guard still runs.
    const bare = request(h.app);
    const res = await bare.get('/api/businesses/00000000-0000-4000-8000-000000000000/customers')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
  });

  it('stops working the moment the session is logged out', async () => {
    const { token } = await signedIn();
    const bare = request(h.app);
    const out = await bare.post('/api/auth/logout').set('Authorization', `Bearer ${token}`);
    expect(out.status).toBe(200);
    const me = await request(h.app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(me.body.user ?? null).toBeNull();
    const guarded = await request(h.app).get('/api/businesses').set('Authorization', `Bearer ${token}`);
    expect(guarded.status).toBe(401);
  });

  it('puts the cookie back from the header after a cold start', async () => {
    const { token } = await signedIn();
    const bare = request(h.app);
    const renewed = await bare.post('/api/auth/session').set('Authorization', `Bearer ${token}`);
    expect(renewed.status).toBe(200);
    const cookie = String(renewed.headers['set-cookie'] || '');
    expect(cookie).toContain('tg_session=');
    // And that cookie is a working credential on its own.
    const me = await request(h.app).get('/api/auth/me').set('Cookie', cookie.split(';')[0]);
    expect(me.status).toBe(200);
  });

  it('does not accept a token from another session after a password change', async () => {
    const { token } = await signedIn();
    const bare = request(h.app);
    const changed = await bare.post('/api/auth/change-password')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: TEST_PASSWORD, newPassword: TEST_NEW_PASSWORD });
    expect(changed.status).toBe(200);
    const me = await request(h.app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(me.body.user ?? null).toBeNull();
    const guarded = await request(h.app).get('/api/businesses').set('Authorization', `Bearer ${token}`);
    expect(guarded.status).toBe(401);
  });
});
