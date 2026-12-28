import { nowIso, randomToken, sha256, uuid } from '../lib/ids';
import type { Db } from '../db';

/** One hour, the same window the emailed link has always used. */
export const RESET_TTL_MS = 3_600_000;

/**
 * Mints a single-use password-reset token.
 *
 * The token itself is returned to the caller and stored nowhere: only its sha256 goes into
 * auth_tokens, so a copy of the database cannot be turned back into a working link. Both the
 * emailed reset and the admin's reset mint through this function, so there is one expiry and one
 * redemption path rather than two that drift apart.
 */
export function mintPasswordReset(db: Db, profileId: string): { token: string; expiresAt: string } {
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + RESET_TTL_MS).toISOString();
  db.run(
    `INSERT INTO auth_tokens (id, profile_id, kind, token_hash, expires_at, created_at)
     VALUES (?, ?, 'password_reset', ?, ?, ?)`,
    [uuid(), profileId, sha256(token), expiresAt, nowIso()],
  );
  return { token, expiresAt };
}
