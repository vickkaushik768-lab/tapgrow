import { Router } from 'express';
import { z } from 'zod';
import { env } from '../env';
import { badRequest } from '../lib/errors';
import { asyncHandler } from '../lib/http';
import { requireAuth } from '../lib/auth';
import { getStorage, storageStatus } from '../services/storage';

const ALLOWED: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

export function uploadRouter(): Router {
  const router = Router();
  router.get('/config', (_req, res) => {
    res.json({ storage: storageStatus() });
  });

  router.post('/logo', requireAuth, asyncHandler(async (req, res) => {
    const { dataUrl } = z.object({ dataUrl: z.string().min(40) }).parse(req.body);
    const match = /^data:([a-z/+]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    if (!match) throw badRequest('Upload a PNG, JPEG or WebP image.');
    const mime = match[1];
    if (!ALLOWED[mime]) throw badRequest('Only PNG, JPEG and WebP logos are accepted. SVG is rejected because it can carry script.');
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length > env.maxLogoBytes) throw badRequest(`That logo is larger than ${Math.round(env.maxLogoBytes / 1024)} KB.`);
    const sig = buffer.subarray(0, 12);
    const isPng = sig[0] === 0x89 && sig.toString('ascii', 1, 4) === 'PNG';
    const isJpeg = sig[0] === 0xff && sig[1] === 0xd8;
    const isWebp = sig.toString('ascii', 0, 4) === 'RIFF' && sig.toString('ascii', 8, 12) === 'WEBP';
    if (!(isPng || isJpeg || isWebp)) throw badRequest('That file is not a real image.');
    const stored = await getStorage().put({ buffer, contentType: mime, ext: ALLOWED[mime], prefix: 'logos' });
    res.status(201).json({
      url: stored.url,
      bytes: stored.bytes,
      backend: stored.backend,
      ephemeral: getStorage().ephemeral,
      note: storageStatus().note,
    });
  }));
  return router;
}
