import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/*
 * GitHub sign-in from the mobile app (OAuth in an in-app browser):
 *
 * 1. The app makes a random `verifier`, and opens /api/auth/github?client=mobile with
 *    challenge = base64url(sha256(verifier)) and the app URL to come back to.
 * 2. After GitHub, the callback sends the browser back to the app with a one-time `code`
 *    (never the session token: links can be seen by other apps and end up in logs).
 * 3. The app trades code + verifier for a session at POST /api/auth/token/github. Only the app
 *    that started the flow knows the verifier (PKCE), so a stolen link is useless.
 *
 * Connecting GitHub for private repositories needs to know who is signed in, but the in-app
 * browser has no session; the app first gets a short-lived one-time `link` code (with its
 * bearer token) and passes it in the URL.
 *
 * Everything lives in memory for a few minutes: a server restart only makes a pending sign-in
 * start over.
 */

/** Started sign-ins wait this long for GitHub to come back. */
export const MOBILE_FLOW_TTL_MS = 10 * 60_000;
/** The code in the link back to the app works this long, once. */
export const MOBILE_CODE_TTL_MS = 2 * 60_000;
/** The link code for connecting GitHub works this long, once. */
export const LINK_CODE_TTL_MS = 5 * 60_000;

const BASE64URL_SHA256 = /^[A-Za-z0-9_-]{43}$/;
const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;
const MAX_PENDING = 1000;

export type MobileIntent = 'signin' | 'private';

export interface MobileFlow {
  returnUrl: string;
  intent: MobileIntent;
  /** Sign-in: the PKCE challenge. */
  challenge?: string;
  /** Connecting GitHub: the user who asked for it. */
  userId?: string;
}

const sha256 = (text: string) => createHash('sha256').update(text).digest();
const hashKey = (text: string) => sha256(text).toString('hex');

/** base64url(sha256(verifier)), as the app computes it. */
export function challengeFor(verifier: string): string {
  return sha256(verifier).toString('base64url');
}

/**
 * Where the browser may send the user back to: the installed app (`onboarder://`) or Expo Go
 * while developing (`exp://` / `exps://`). Anything else (web pages included) is refused so the
 * flow can't be pointed at another site.
 */
export function isAppReturnUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 300) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return ['onboarder:', 'exp:', 'exps:'].includes(url.protocol) && !url.username && !url.password;
}

export function isChallenge(value: unknown): value is string {
  return typeof value === 'string' && BASE64URL_SHA256.test(value);
}

export function isVerifier(value: unknown): value is string {
  return typeof value === 'string' && VERIFIER.test(value);
}

/** Adds query parameters to the app URL (keeps any it already has). */
export function appUrl(returnUrl: string, params: Record<string, string>): string {
  const url = new URL(returnUrl);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.toString();
}

interface Expiring<T> {
  value: T;
  expires: number;
}

/** A map whose entries expire and are taken out on first use. */
class OneTime<T> {
  private readonly entries = new Map<string, Expiring<T>>();
  constructor(private readonly now: () => number) {}

  put(key: string, value: T, ttlMs: number): void {
    this.sweep();
    // A flood of started-but-never-finished flows must not grow memory without bound.
    if (this.entries.size >= MAX_PENDING) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
    this.entries.set(key, { value, expires: this.now() + ttlMs });
  }

  take(key: string): T | null {
    const entry = this.entries.get(key);
    if (!entry) return null;
    this.entries.delete(key);
    return entry.expires > this.now() ? entry.value : null;
  }

  private sweep(): void {
    const now = this.now();
    for (const [key, entry] of this.entries) if (entry.expires <= now) this.entries.delete(key);
  }
}

export class MobileAuthFlows {
  private readonly flows: OneTime<MobileFlow>;
  private readonly codes: OneTime<{ userId: string; challenge: string }>;
  private readonly links: OneTime<string>;

  constructor(now: () => number = Date.now) {
    this.flows = new OneTime(now);
    this.codes = new OneTime(now);
    this.links = new OneTime(now);
  }

  /** Remembers a started sign-in under its OAuth state. */
  start(state: string, flow: MobileFlow): void {
    this.flows.put(state, flow, MOBILE_FLOW_TTL_MS);
  }

  /** The flow for a state, once. */
  finish(state: string): MobileFlow | null {
    return this.flows.take(state);
  }

  /** A one-time code for the link back to the app. */
  issueCode(userId: string, challenge: string): string {
    const code = randomBytes(32).toString('base64url');
    this.codes.put(hashKey(code), { userId, challenge }, MOBILE_CODE_TTL_MS);
    return code;
  }

  /** The user of a code, if the verifier matches its challenge; the code is used up either way. */
  redeemCode(code: string, verifier: string): string | null {
    if (typeof code !== 'string' || code.length > 100 || !isVerifier(verifier)) return null;
    const entry = this.codes.take(hashKey(code));
    if (!entry) return null;
    const expected = Buffer.from(entry.challenge);
    const actual = Buffer.from(challengeFor(verifier));
    return expected.length === actual.length && timingSafeEqual(expected, actual)
      ? entry.userId
      : null;
  }

  /** A one-time code that lets the in-app browser act for this user (connect GitHub). */
  issueLink(userId: string): string {
    const link = randomBytes(32).toString('base64url');
    this.links.put(hashKey(link), userId, LINK_CODE_TTL_MS);
    return link;
  }

  redeemLink(link: unknown): string | null {
    if (typeof link !== 'string' || link.length > 100) return null;
    return this.links.take(hashKey(link));
  }
}
