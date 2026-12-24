import type { Request, Response } from 'express';

export const SESSION_COOKIE = 'onboarder_session';
export const OAUTH_STATE_COOKIE = 'onboarder_oauth_state';

/** Parses the Cookie header (no dependency needed for this). */
export function readCookie(req: Request, name: string): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(eq + 1).trim());
    } catch {
      return null;
    }
  }
  return null;
}

const BEARER = /^Bearer ([A-Za-z0-9_-]{20,200})$/;

/**
 * The session token of a request: the browser's cookie, or `Authorization: Bearer <token>` from
 * the mobile app (which can't rely on cookies).
 */
export function readSessionToken(req: Request): string | null {
  const cookie = readCookie(req, SESSION_COOKIE);
  if (cookie) return cookie;
  const match = BEARER.exec(req.headers.authorization?.trim() ?? '');
  return match ? match[1]! : null;
}

/** HttpOnly, SameSite=Lax (no cross-site POSTs carry it), Secure whenever the request is HTTPS. */
export function setCookie(
  req: Request,
  res: Response,
  name: string,
  value: string,
  options: { maxAgeSeconds: number; path?: string },
): void {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${options.path ?? '/'}`,
    `Max-Age=${options.maxAgeSeconds}`,
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (req.secure) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

export function clearCookie(req: Request, res: Response, name: string, path = '/'): void {
  setCookie(req, res, name, '', { maxAgeSeconds: 0, path });
}
