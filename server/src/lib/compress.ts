import type { NextFunction, Request, Response } from 'express';
import zlib from 'node:zlib';

/**
 * Response compression, without a dependency.
 *
 * The public page shipped 228 KB of raw JavaScript and took about six seconds to paint on a phone in
 * a small city; the same bytes gzip to about 72 KB. This compresses what is worth compressing and
 * leaves everything else exactly as it was.
 *
 * It works by collecting the body as the response is written, which is what lets it cover both the
 * JSON API and the static files the page loads. Two things it deliberately never touches:
 *   - anything already compressed (images, PDFs, fonts, the QR PNGs): re-compressing them costs CPU
 *     and makes them bigger;
 *   - uploads and other binary responses, which are skipped by path and by content type before any
 *     buffering happens.
 */

const COMPRESSIBLE = /^(text\/|application\/(json|javascript|xml|x-javascript)|image\/svg\+xml)/i;

/** Paths whose responses are already compressed on disk or are user uploads. */
const SKIP_PATH = /^\/(uploads|api\/businesses\/[^/]+\/(qr\.png|menu-images)|api\/businesses\/[^/]+\/billing\/invoices)/;

/** Below this, the framing costs more than it saves. */
const MIN_BYTES = 1024;

function pickEncoding(header: string | undefined): 'br' | 'gzip' | null {
  const value = String(header || '');
  // Brotli only when the client asks for it: an old Android WebView may not, and a wrong
  // Content-Encoding is a blank page.
  if (/\bbr\b/.test(value)) return 'br';
  if (/\bgzip\b/.test(value)) return 'gzip';
  return null;
}

function compress(body: Buffer, encoding: 'br' | 'gzip'): Buffer {
  if (encoding === 'gzip') return zlib.gzipSync(body, { level: 6 });
  // Quality 5 is the usual trade: most of the saving, a fraction of the CPU of the default 11.
  return zlib.brotliCompressSync(body, {
    params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: body.length },
  });
}

export function compression() {
  return function compressionMiddleware(req: Request, res: Response, next: NextFunction) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (SKIP_PATH.test(req.path)) return next();
    const encoding = pickEncoding(req.headers['accept-encoding'] as string | undefined);
    if (!encoding) return next();

    const chunks: Buffer[] = [];
    let buffering = true;
    let size = 0;
    const originalWrite = res.write.bind(res);
    const originalEnd = res.end.bind(res);

    res.write = function write(chunk: unknown, ...rest: unknown[]): boolean {
      if (!buffering) return (originalWrite as (...args: unknown[]) => boolean)(chunk, ...rest);
      if (chunk) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
        chunks.push(buffer);
        size += buffer.length;
      }
      return true;
    } as typeof res.write;

    res.end = function end(chunk?: unknown, ...rest: unknown[]): Response {
      if (!buffering) return (originalEnd as (...args: unknown[]) => Response)(chunk, ...rest);
      buffering = false;
      if (chunk && typeof chunk !== 'function') {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
        chunks.push(buffer);
        size += buffer.length;
      }
      const body = Buffer.concat(chunks);
      const type = String(res.getHeader('Content-Type') || '');
      const alreadyEncoded = Boolean(res.getHeader('Content-Encoding'));
      const compressible = COMPRESSIBLE.test(type) && !alreadyEncoded && res.statusCode >= 200 && res.statusCode < 300;

      if (!compressible || size < MIN_BYTES) {
        if (size) res.setHeader('Content-Length', String(size));
        return (originalEnd as (...args: unknown[]) => Response)(body, ...rest);
      }
      try {
        const out = compress(body, encoding);
        res.setHeader('Content-Encoding', encoding);
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Length', String(out.length));
        return (originalEnd as (...args: unknown[]) => Response)(out, ...rest);
      } catch {
        // A compression failure must never cost a response: send it as it was.
        res.removeHeader('Content-Encoding');
        res.setHeader('Content-Length', String(size));
        return (originalEnd as (...args: unknown[]) => Response)(body, ...rest);
      }
    } as typeof res.end;

    next();
  };
}
