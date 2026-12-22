import { createHash, timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';
import { HttpError } from './errors.js';

export const API_KEY_HEADER = 'x-api-key';

/**
 * CORS from configuration: only listed origins (or "*") get CORS headers; preflight requests
 * are answered here. Same-origin requests (the web app behind the Vite proxy or nginx) need none.
 */
export function cors(allowedOrigins: readonly string[]): RequestHandler {
  const any = allowedOrigins.includes('*');
  const allowed = new Set(allowedOrigins);
  return (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && (any || allowed.has(origin))) {
      res.setHeader('Access-Control-Allow-Origin', any ? '*' : origin);
      if (!any) res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', `content-type, accept, ${API_KEY_HEADER}`);
      res.setHeader('Access-Control-Max-Age', '600');
    }
    if (req.method === 'OPTIONS') {
      res.status(origin && (any || allowed.has(origin)) ? 204 : 403).end();
      return;
    }
    next();
  };
}

/** Constant-time comparison (hashing first makes the lengths equal). */
export function keysMatch(given: string, expected: string): boolean {
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

/**
 * Optional single API key: when configured, every /api request must send it in the
 * `x-api-key` header. /healthz stays open so container healthchecks and the status badge work;
 * it reveals no repository data.
 */
export function requireApiKey(apiKey: string | null): RequestHandler {
  return (req, _res, next) => {
    if (!apiKey || !req.path.startsWith('/api/')) {
      next();
      return;
    }
    const given = req.headers[API_KEY_HEADER];
    if (typeof given === 'string' && keysMatch(given, apiKey)) {
      next();
      return;
    }
    next(
      new HttpError(
        401,
        'api_key_required',
        given
          ? 'The API key is not correct.'
          : 'This server requires an API key. Enter it on the System page.',
      ),
    );
  };
}

/** Request headers that must never appear in logs. */
export const REDACTED_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  `req.headers["${API_KEY_HEADER}"]`,
  'res.headers["set-cookie"]',
];
