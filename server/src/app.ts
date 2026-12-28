import fs from 'node:fs';
import path from 'node:path';
import express, { type Express } from 'express';
import cookieParser from 'cookie-parser';
import { compression } from './lib/compress';
import { env } from './env';
import type { Db } from './db';
import { attachUser } from './lib/auth';
import { errorHandler, notFoundHandler } from './lib/http';
import { rateLimit } from './lib/ratelimit';
import { AppError } from './lib/errors';
import { bootRestoreState } from './services/dbSync';
import { authRouter } from './routes/auth';
import { businessRouter } from './routes/businesses';
import { adminRouter } from './routes/admin';
import { publicRouter, qrResolveHandler } from './routes/public';
import { uploadRouter } from './routes/uploads';
import { notificationRouter } from './routes/notifications';

export function createApp(db: Db): Express {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "img-src 'self' data: blob: https:",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com data:",
        "script-src 'self'",
        "connect-src 'self'",
        "frame-ancestors 'self'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; '),
    );
    if (env.isProd && env.appUrl.startsWith('https://')) {
      res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
    }
    next();
  });

  // Before everything that writes a body, so the JSON API and the static files both get it.
  app.use(compression());

  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));

  // Same-origin check for state-changing requests, alongside SameSite=Lax cookies.
  app.use('/api', (req, _res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.headers.origin;
    if (!origin) return next();
    try {
      const allowed = new URL(env.appUrl).origin;
      const given = new URL(origin).origin;
      if (given === allowed || (env.nodeEnv !== 'production' && /^http:\/\/localhost(:\d+)?$/.test(given))) return next();
    } catch {
      /* fall through */
    }
    next(new AppError(403, 'bad_origin', 'Request blocked: origin mismatch.'));
  });

  app.use('/api', rateLimit());
  app.use(attachUser(db));

  app.use('/api/auth', authRouter(db));
  app.use('/api/businesses', businessRouter(db));
  app.use('/api/admin', adminRouter(db));
  app.use('/api/public', publicRouter(db));
  app.use('/api/uploads', uploadRouter());
  app.use('/api/notifications', notificationRouter(db));

  /**
   * Health, which touches the database.
   *
   * A check that reads nothing cannot fail, so it cannot tell a working service from one that
   * booted on an empty or half-restored file. This counts a real table, reports what the boot
   * restore did, and answers 503 when the database cannot be read. It is also what the keep-warm
   * workflow pings, which is why it is cheap: one indexed count, no joins.
   */
  app.get('/api/health', (_req, res) => {
    let database: 'ok' | 'unreadable' = 'ok';
    let profiles: number | null = null;
    try {
      profiles = Number(db.get('SELECT COUNT(*) AS c FROM profiles')?.c ?? 0);
    } catch (err) {
      database = 'unreadable';
      console.error(`[health] database read failed: ${(err as Error).message}`);
    }
    const restore = bootRestoreState();
    const ok = database === 'ok';
    res.status(ok ? 200 : 503).json({
      ok,
      service: 'tapgrow',
      dialect: db.dialect,
      database,
      profiles,
      restore,
      time: new Date().toISOString(),
    });
  });

  app.get('/q/:code', qrResolveHandler(db));

  fs.mkdirSync(env.uploadDir, { recursive: true });
  app.use('/uploads', express.static(env.uploadDir, { maxAge: '7d', index: false, dotfiles: 'deny' }));

  const webDist = path.resolve(process.cwd(), 'web/dist');
  if (fs.existsSync(webDist)) {
    app.use(express.static(webDist, { index: false, maxAge: '1h' }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) return next();
      res.sendFile(path.join(webDist, 'index.html'));
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
