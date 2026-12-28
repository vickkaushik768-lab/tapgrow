import { Router } from 'express';
import { z } from 'zod';
import { env } from '../env';
import type { Db } from '../db';
import { nowIso, sha256, uuid } from '../lib/ids';
import { hashPassword, passwordProblems, verifyPassword } from '../lib/password';
import { badRequest, conflict, unavailable, unauthorized } from '../lib/errors';
import { asyncHandler } from '../lib/http';
import { loginSchema, registerSchema, emailSchema } from '../lib/validate';
import { createSession, destroyAllSessions, destroySession, requireAuth, SESSION_COOKIE, cookieOptions } from '../lib/auth';
import { audit } from '../lib/audit';
import { authRateLimit } from '../lib/ratelimit';
import { pushSnapshotNow, pushSnapshotNowAndWait, retrySnapshotUntilStored, signupStorageUnavailable } from '../services/dbSync';
import { mintPasswordReset } from '../services/passwordReset';

export function authRouter(db: Db): Router {
  const router = Router();

  const publicUser = (row: Record<string, any>) => ({
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    emailVerified: Number(row.email_verified) === 1,
    createdAt: row.created_at,
  });

  router.post(
    '/register',
    authRateLimit,
    asyncHandler(async (req, res) => {
      const input = registerSchema.parse(req.body);
      // Passwords have no meaningful surrounding whitespace, and an Android keyboard can add
      // a trailing space without the user seeing it. Trim once, at signup, so what is stored is
      // what the user meant to type.
      const password = input.password.trim();
      const problems = passwordProblems(password);
      if (problems.length) throw badRequest(problems.join(' '), problems);
      const existing = db.get('SELECT id FROM profiles WHERE email = ?', [input.email]);
      if (existing) throw conflict('An account with that email already exists. Sign in instead.');

      // A signup we cannot store is a signup we should not accept: a retry inside this process
      // does not survive a restart. Existing accounts and sessions are untouched by this.
      if (signupStorageUnavailable()) {
        throw unavailable('TapGrow cannot save new accounts right now because its storage is not responding. Please try again in a few minutes.');
      }


      const id = uuid();
      const now = nowIso();
      db.run(
        `INSERT INTO profiles (id, email, password_hash, full_name, phone, role, email_verified, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'user', 0, ?, ?)`,
        [id, input.email, hashPassword(password), input.fullName, input.phone ?? null, now, now],
      );
      // No confirmation email and no verification step: TapGrow does not send email at all, so an
      // account is simply an account. Password recovery is the operator's reset, which does not
      // need a mailbox. email_verified stays in the data for older rows and reads 0 here, but
      // nothing asks anyone to confirm anything.
      const session = createSession(db, id, req.headers['user-agent']);
      res.cookie(SESSION_COOKIE, session.token, cookieOptions());
      audit(db, { actorId: id, actorEmail: input.email, action: 'auth.registered', entityType: 'profile', entityId: id });
      // A new account is durable before this response leaves, in the common case: the snapshot
      // holding it is stored first, bounded so a slow store cannot hold up a signup. If the store
      // does not answer in time the account still exists and the session still works, so the
      // response stays 201 - telling the person their signup failed when it did not would be worse,
      // and their retry would hit "email already in use". A background retry keeps trying until a
      // snapshot lands, and any later snapshot makes this account durable because it is the whole
      // file.
      const stored = await pushSnapshotNowAndWait();
      if (!stored) {
        retrySnapshotUntilStored(env.databasePath, { reason: 'signup', profileId: id }, {
          baseDelayMs: env.dbSyncRetryBaseMs,
        });
      }
      res.status(201).json({ user: publicUser(db.get('SELECT * FROM profiles WHERE id = ?', [id])!), token: session.token });
    }),
  );

  router.post(
    '/login',
    authRateLimit,
    asyncHandler(async (req, res) => {
      const input = loginSchema.parse(req.body);
      const row = db.get('SELECT * FROM profiles WHERE email = ?', [input.email]);
      // Try the trimmed password first, then the exact text as typed. Accounts created before
      // signup started trimming may still carry a stray leading or trailing space.
      const typed = input.password;
      const candidates = typed === typed.trim() ? [typed] : [typed.trim(), typed];
      const ok = Boolean(row) && candidates.some((candidate) => verifyPassword(candidate, row!.password_hash as string));
      if (!row || !ok) {
        throw unauthorized('Email or password is incorrect.');
      }
      db.run('UPDATE profiles SET last_login_at = ? WHERE id = ?', [nowIso(), row.id]);
      const session = createSession(db, row.id as string, req.headers['user-agent']);
      res.cookie(SESSION_COOKIE, session.token, cookieOptions());
      audit(db, { actorId: row.id as string, actorEmail: row.email as string, action: 'auth.login', entityType: 'profile', entityId: row.id as string });
      // The session row is part of the snapshot at once, so a restart cannot log the user out
      // for up to a full sync interval.
      pushSnapshotNow();
      // The token is also handed back in the body so the client can keep it somewhere a WebView
      // writes to disk (localStorage) and send it as a bearer token when the cookie is gone. It is
      // the same session row and the same expiry as the cookie.
      res.json({ user: publicUser(row), token: session.token });
    }),
  );

  /**
   * Re-establishes the cookie from a bearer token.
   *
   * A cold start can lose the WebView's cookie jar. The client still holds the token, and this puts
   * the cookie back so everything that navigates rather than fetches - a QR PNG, an invoice PDF -
   * keeps working without an Authorization header.
   */
  router.post('/session', requireAuth, (req, res) => {
    if (req.sessionToken) res.cookie(SESSION_COOKIE, req.sessionToken, cookieOptions());
    res.json({ ok: true });
  });

  router.post('/logout', (req, res) => {
    if (req.sessionId) destroySession(db, req.sessionId);
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  router.get('/me', (req, res) => {
    res.json({ user: req.user ?? null });
  });

  /**
   * Password recovery, without email.
   *
   * TapGrow does not send mail, so there is no link to send. The honest answer is that the
   * operator resets it: an admin mints a one-time link on the Users screen and passes it over.
   * This endpoint deliberately does not mint a token nobody can receive, and it answers the same
   * way whether the address exists or not, so it cannot be used to probe for accounts.
   */
  router.post(
    '/password-reset/request',
    authRateLimit,
    asyncHandler(async (req, res) => {
      z.object({ email: emailSchema }).parse(req.body);
      res.json({
        ok: true,
        message: 'Password recovery is handled by the TapGrow team. Ask us and we will send you a one-time link.',
      });
    }),
  );

  router.post(
    '/password-reset/confirm',
    authRateLimit,
    asyncHandler(async (req, res) => {
      const { token, password } = z
        .object({ token: z.string().min(10), password: z.string().min(10).max(200) })
        .parse(req.body);
      const problems = passwordProblems(password);
      if (problems.length) throw badRequest(problems.join(' '), problems);
      const row = db.get(
        `SELECT * FROM auth_tokens WHERE token_hash = ? AND kind = 'password_reset' AND used_at IS NULL`,
        [sha256(token)],
      );
      if (!row) throw badRequest('That reset link is not valid. Request a new one.');
      if (new Date(row.expires_at as string).getTime() < Date.now()) throw badRequest('That reset link has expired. Request a new one.');
      const now = nowIso();
      db.run('UPDATE auth_tokens SET used_at = ? WHERE id = ?', [now, row.id]);
      db.run('UPDATE profiles SET password_hash = ?, updated_at = ? WHERE id = ?', [hashPassword(password), now, row.profile_id]);
      destroyAllSessions(db, row.profile_id as string);
      audit(db, { actorId: row.profile_id as string, action: 'auth.password_reset', entityType: 'profile', entityId: row.profile_id as string });
      res.json({ ok: true });
    }),
  );

  router.post(
    '/change-password',
    requireAuth,
    asyncHandler(async (req, res) => {
      const { currentPassword, newPassword } = z
        .object({ currentPassword: z.string().min(1), newPassword: z.string().min(10).max(200) })
        .parse(req.body);
      const row = db.get('SELECT * FROM profiles WHERE id = ?', [req.user!.id]);
      if (!row || !verifyPassword(currentPassword, row.password_hash as string)) {
        throw badRequest('Your current password is not correct.');
      }
      const problems = passwordProblems(newPassword);
      if (problems.length) throw badRequest(problems.join(' '), problems);
      db.run('UPDATE profiles SET password_hash = ?, updated_at = ? WHERE id = ?', [hashPassword(newPassword), nowIso(), req.user!.id]);
      destroyAllSessions(db, req.user!.id);
      const session = createSession(db, req.user!.id, req.headers['user-agent']);
      res.cookie(SESSION_COOKIE, session.token, cookieOptions());
      res.json({ ok: true });
    }),
  );

  router.patch(
    '/profile',
    requireAuth,
    asyncHandler(async (req, res) => {
      const input = z
        .object({ fullName: z.string().trim().min(2).max(120).optional(), phone: z.string().trim().max(20).nullable().optional() })
        .parse(req.body);
      const now = nowIso();
      if (input.fullName !== undefined) db.run('UPDATE profiles SET full_name = ?, updated_at = ? WHERE id = ?', [input.fullName, now, req.user!.id]);
      if (input.phone !== undefined) db.run('UPDATE profiles SET phone = ?, updated_at = ? WHERE id = ?', [input.phone, now, req.user!.id]);
      res.json({ user: publicUser(db.get('SELECT * FROM profiles WHERE id = ?', [req.user!.id])!) });
    }),
  );

  return router;
}
