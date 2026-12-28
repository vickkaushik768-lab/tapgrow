import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { ADMIN, TEST_PASSWORD, makeHarness } from '../helpers';

/**
 * An admin can get a locked-out owner back in without email.
 *
 * Reset used to be email-only: the token is stored as a hash, so when mail is refused the link is
 * unrecoverable and nobody, including the operator, can help. The admin path mints the same kind of
 * link and shows it once, with the same hour and the same single use, so there is one behaviour
 * rather than two that drift.
 */
describe('an admin can reset an owner password without email', () => {
  it('mints a link that changes the password once, and records who minted it without the link', async () => {
    const { app, db } = makeHarness();
    const owner = await request(app).post('/api/auth/register').send({
      email: 'locked-out@example.com',
      password: TEST_PASSWORD,
      fullName: 'Locked Out',
    });
    expect(owner.status).toBe(201);

    const admin = request.agent(app);
    expect((await admin.post('/api/auth/login').send(ADMIN)).status).toBe(200);
    const minted = await admin.post(`/api/admin/users/${owner.body.user.id}/password-reset`).send({});
    expect(minted.status).toBe(200);
    expect(minted.body.url).toContain('/reset-password?token=');
    const token = String(minted.body.url).split('token=')[1];

    // The token is not stored: a copy of the database cannot be turned back into a working link.
    const row = db.get("SELECT token_hash FROM auth_tokens WHERE kind = 'password_reset' AND profile_id = ?", [
      owner.body.user.id,
    ])!;
    expect(row.token_hash).toBeTruthy();
    expect(String(row.token_hash)).not.toContain(token);

    // The audit row says who minted it and when, and carries no link.
    const log = db.get("SELECT * FROM audit_logs WHERE action = 'admin.password_reset_minted' ORDER BY created_at DESC LIMIT 1")!;
    expect(log.entity_id).toBe(owner.body.user.id);
    expect(log.actor_email).toBe(ADMIN.email);
    expect(String(log.metadata || '')).not.toContain(token);

    const confirmed = await request(app)
      .post('/api/auth/password-reset/confirm')
      .send({ token, password: 'brand-new-owner-password1' });
    expect(confirmed.status).toBe(200);

    // The old password stops working and the new one works.
    expect(
      (await request(app).post('/api/auth/login').send({ email: 'locked-out@example.com', password: TEST_PASSWORD })).status,
    ).toBe(401);
    expect(
      (await request(app).post('/api/auth/login').send({ email: 'locked-out@example.com', password: 'brand-new-owner-password1' })).status,
    ).toBe(200);

    // One use only.
    const again = await request(app)
      .post('/api/auth/password-reset/confirm')
      .send({ token, password: 'yet-another-owner-password2' });
    expect(again.status).toBe(400);
  });

  it('refuses an expired link', async () => {
    const { app, db } = makeHarness();
    const owner = await request(app).post('/api/auth/register').send({
      email: 'expired-link@example.com',
      password: TEST_PASSWORD,
      fullName: 'Expired Link',
    });
    const admin = request.agent(app);
    await admin.post('/api/auth/login').send(ADMIN);
    const minted = await admin.post(`/api/admin/users/${owner.body.user.id}/password-reset`).send({});
    const token = String(minted.body.url).split('token=')[1];
    db.run("UPDATE auth_tokens SET expires_at = ? WHERE kind = 'password_reset' AND profile_id = ?", [
      new Date(Date.now() - 60_000).toISOString(),
      owner.body.user.id,
    ]);
    const confirmed = await request(app)
      .post('/api/auth/password-reset/confirm')
      .send({ token, password: 'brand-new-owner-password1' });
    expect(confirmed.status).toBe(400);
    expect(String(confirmed.body?.error?.message || '')).toContain('expired');
  });

  it('is not available to a signed-in owner', async () => {
    const { app } = makeHarness();
    const owner = request.agent(app);
    const created = await owner.post('/api/auth/register').send({
      email: 'not-an-admin@example.com',
      password: TEST_PASSWORD,
      fullName: 'Not An Admin',
    });
    const attempt = await owner.post(`/api/admin/users/${created.body.user.id}/password-reset`).send({});
    expect(attempt.status).toBe(403);
  });

  it('shows the last failed mail for an account, read-only', async () => {
    const { app, db } = makeHarness();
    const owner = await request(app).post('/api/auth/register').send({
      email: 'mail-failed@example.com',
      password: TEST_PASSWORD,
      fullName: 'Mail Failed',
    });
    // A provider refusal, exactly as the mailer records it.
    db.run(
      `INSERT INTO email_outbox (id, to_email, subject, body, kind, status, provider, error, created_at)
       VALUES ('outbox-test-1', ?, 'Reset your TapGrow password', 'Reset your TapGrow password here:\nhttp://localhost/reset-password?token=abc123', 'password_reset', 'failed', 'resend', 'provider 403', ?)`,
      ['mail-failed@example.com', new Date().toISOString()],
    );
    const admin = request.agent(app);
    await admin.post('/api/auth/login').send(ADMIN);
    const res = await admin.get(`/api/admin/users/${owner.body.user.id}/mail-failure`);
    expect(res.status).toBe(200);
    expect(res.body.failure.kind).toBe('password_reset');
    expect(res.body.failure.error).toContain('403');
    expect(res.body.failure.body).toContain('/reset-password?token=abc123');
    // Read-only: the row is unchanged by reading it.
    const row = db.get("SELECT status, error FROM email_outbox WHERE id = 'outbox-test-1'")!;
    expect(row.status).toBe('failed');
    expect(row.error).toBe('provider 403');
  });
});
