import type { NextFunction, Request, Response } from 'express';
import { env } from '../env';
import type { Db } from '../db';
import { addDays, nowIso, randomToken, sha256, uuid } from './ids';
import { forbidden, unauthorized } from './errors';

export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  role: 'user' | 'admin';
  emailVerified: boolean;
}

export const SESSION_COOKIE = 'tg_session';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: SessionUser;
      sessionId?: string;
      /** The raw session token this request authenticated with, from the cookie or the header. */
      sessionToken?: string;
    }
  }
}

export function cookieOptions() {
  const secure = env.appUrl.startsWith('https://');
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure,
    path: '/',
    maxAge: env.sessionTtlDays * 86_400_000,
  };
}

export function createSession(db: Db, profileId: string, userAgent?: string) {
  const token = randomToken(32);
  const id = uuid();
  const createdAt = nowIso();
  db.run(
    `INSERT INTO sessions (id, profile_id, token_hash, user_agent, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [id, profileId, sha256(token), (userAgent || '').slice(0, 300), createdAt, addDays(createdAt, env.sessionTtlDays)],
  );
  return { token, id, expiresAt: addDays(createdAt, env.sessionTtlDays) };
}

export function destroySession(db: Db, sessionId: string) {
  db.run('UPDATE sessions SET revoked_at = ? WHERE id = ?', [nowIso(), sessionId]);
}

export function destroyAllSessions(db: Db, profileId: string) {
  db.run('UPDATE sessions SET revoked_at = ? WHERE profile_id = ? AND revoked_at IS NULL', [nowIso(), profileId]);
}

/**
 * The token a request carries.
 *
 * The browser sends the cookie. The Android shell sends the same token in an Authorization header,
 * because a WebView's cookie jar is not written to disk before the process dies and a cold start
 * would otherwise land on the sign-in screen. Both are the same session row and the same token hash,
 * so every permission check downstream is unchanged.
 */
export function sessionTokenFrom(req: Request): string | undefined {
  const header = req.headers?.authorization;
  if (typeof header === 'string') {
    const match = /^Bearer\s+(.+)$/i.exec(header.trim());
    if (match) return match[1].trim();
  }
  const cookie = req.cookies?.[SESSION_COOKIE] as string | undefined;
  return cookie || undefined;
}

function userFromToken(db: Db, token: string | undefined): { user: SessionUser; sessionId: string } | null {
  if (!token) return null;
  const row = db.get(
    `SELECT s.id AS session_id, s.expires_at, p.id, p.email, p.full_name, p.role, p.email_verified
       FROM sessions s JOIN profiles p ON p.id = s.profile_id
      WHERE s.token_hash = ? AND s.revoked_at IS NULL`,
    [sha256(token)],
  );
  if (!row) return null;
  if (new Date(row.expires_at as string).getTime() < Date.now()) return null;
  return {
    user: {
      id: row.id as string,
      email: row.email as string,
      fullName: (row.full_name as string) || '',
      role: (row.role as 'user' | 'admin') || 'user',
      emailVerified: Number(row.email_verified) === 1,
    },
    sessionId: row.session_id as string,
  };
}

export function attachUser(db: Db) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const token = sessionTokenFrom(req);
    const found = userFromToken(db, token);
    if (found) {
      req.user = found.user;
      req.sessionId = found.sessionId;
      req.sessionToken = token;
    }
    next();
  };
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(unauthorized());
  next();
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(unauthorized());
  if (req.user.role !== 'admin') return next(forbidden('Administrator access only.'));
  next();
}

export interface BusinessAccess {
  business: Record<string, any>;
  membershipRole: 'owner' | 'staff' | null;
  isAdmin: boolean;
}

export function getBusinessAccess(db: Db, businessId: string, user: SessionUser): BusinessAccess | null {
  const business = db.get('SELECT * FROM businesses WHERE id = ?', [businessId]);
  if (!business) return null;
  const membership = db.get('SELECT role FROM memberships WHERE business_id = ? AND profile_id = ?', [
    businessId,
    user.id,
  ]);
  const isAdmin = user.role === 'admin';
  if (!membership && !isAdmin) return null;
  return {
    business,
    membershipRole: (membership?.role as 'owner' | 'staff') ?? null,
    isAdmin,
  };
}

/** Tenant guard for every /api/businesses/:businessId route. */
export function requireBusiness(db: Db) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(unauthorized());
    const businessId = req.params.businessId;
    const access = getBusinessAccess(db, businessId, req.user);
    if (!access) return next(forbidden('You do not have access to this business.'));
    (req as any).access = access;
    next();
  };
}

export function businessAccess(req: Request): BusinessAccess {
  const access = (req as any).access as BusinessAccess | undefined;
  if (!access) throw forbidden();
  return access;
}
