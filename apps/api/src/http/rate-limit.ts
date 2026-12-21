import type { RequestHandler } from 'express';
import { HttpError } from './errors.js';

export interface RateLimitOptions {
  /** Requests allowed per window and key. */
  limit: number;
  windowMs: number;
  /** What the limit protects, used in the error message. */
  name: string;
  now?: () => number;
  key?: (req: Parameters<RequestHandler>[0]) => string;
}

/**
 * Fixed-window, in-memory rate limiter keyed by client IP. Enough for a single-process,
 * single-user tool; it resets on restart. Responds 429 with Retry-After.
 */
export function rateLimit(options: RateLimitOptions): RequestHandler {
  const now = options.now ?? Date.now;
  const windows = new Map<string, { start: number; count: number }>();
  return (req, res, next) => {
    const key = options.key?.(req) ?? req.ip ?? 'unknown';
    const time = now();
    let window = windows.get(key);
    if (!window || time - window.start >= options.windowMs) {
      window = { start: time, count: 0 };
      windows.set(key, window);
      if (windows.size > 10_000) {
        for (const [k, w] of windows) if (time - w.start >= options.windowMs) windows.delete(k);
      }
    }
    window.count++;
    if (window.count > options.limit) {
      const retryAfter = Math.ceil((window.start + options.windowMs - time) / 1000);
      res.setHeader('Retry-After', String(Math.max(1, retryAfter)));
      next(
        new HttpError(
          429,
          'rate_limited',
          `Too many ${options.name} requests. Try again in ${Math.max(1, retryAfter)} s.`,
          { retryAfterSeconds: Math.max(1, retryAfter) },
        ),
      );
      return;
    }
    next();
  };
}
