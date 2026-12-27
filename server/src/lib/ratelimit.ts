import type { NextFunction, Request, Response } from 'express';
import { env } from '../env';
import { tooMany } from './errors';

type Bucket = { count: number; resetAt: number };
const buckets = new Map<string, Bucket>();

function hit(key: string, windowMs: number, max: number): boolean {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  bucket.count += 1;
  return bucket.count <= max;
}

export function rateLimit(opts: { windowMs?: number; max?: number; key?: (req: Request) => string } = {}) {
  const windowMs = opts.windowMs ?? env.rateLimitWindowMs;
  const max = opts.max ?? env.rateLimitMax;
  return (req: Request, res: Response, next: NextFunction) => {
    const base = opts.key ? opts.key(req) : `${req.ip}|${req.method}|${req.baseUrl}${req.path}`;
    if (!hit(base, windowMs, max)) {
      res.setHeader('Retry-After', Math.ceil(windowMs / 1000));
      next(tooMany());
      return;
    }
    next();
  };
}

export const authRateLimit = rateLimit({
  max: env.authRateLimitMax,
  key: (req) => `auth|${req.ip}|${req.path}`,
});

export const publicWriteRateLimit = rateLimit({
  max: 120,
  windowMs: 60_000,
  key: (req) => `pub|${req.ip}|${req.path}`,
});

export function resetRateLimits() {
  buckets.clear();
}
