import { createHash } from 'node:crypto';
import { env } from '../env';

/**
 * A rotating, irreversible visitor key. It lets us count unique visitors without storing an IP
 * address or a raw user agent: the hash includes the date, so yesterday's key cannot be matched
 * to today's, and the secret keeps it from being reversed by guessing.
 */
export function visitorHash(ip: string | undefined, userAgent: string | undefined, at = new Date()): string {
  const day = at.toISOString().slice(0, 10);
  const secret = env.sessionSecret || 'tapgrow-local-visitor-salt';
  return createHash('sha256').update(`${secret}|${day}|${ip ?? ''}|${userAgent ?? ''}`).digest('hex').slice(0, 20);
}
