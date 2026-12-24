import * as Crypto from 'expo-crypto';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { base64ToBase64Url, bytesToBase64Url } from './base64url';

/*
 * GitHub in an in-app browser. The server sends the browser back to this app with a one-time
 * code (never a session token); the app trades it, with a secret only it knows (PKCE verifier),
 * for a session. See apps/api/src/auth/mobile-flows.ts.
 */

export interface Pkce {
  verifier: string;
  challenge: string;
}

export async function makePkce(): Promise<Pkce> {
  const verifier = bytesToBase64Url(Crypto.getRandomBytes(32));
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, {
    encoding: Crypto.CryptoEncoding.BASE64,
  });
  return { verifier, challenge: base64ToBase64Url(digest) };
}

/** Where the browser comes back to: onboarder://auth, or Expo Go's exp://…/--/auth. */
export function returnUrl(): string {
  return Linking.createURL('auth');
}

export function githubStartUrl(
  serverUrl: string,
  params:
    | { intent: 'signin'; challenge: string; returnTo: string }
    | { intent: 'private'; link: string; returnTo: string },
): string {
  const query = new URLSearchParams({ client: 'mobile', return: params.returnTo });
  if (params.intent === 'signin') query.set('challenge', params.challenge);
  else {
    query.set('intent', 'private');
    query.set('link', params.link);
  }
  return `${serverUrl}/api/auth/github?${query.toString()}`;
}

export interface AuthReturn {
  code?: string;
  error?: string;
  /** Connecting GitHub: connected, taken, no-access, expired or failed. */
  github?: string;
}

export function parseAuthReturn(url: string): AuthReturn {
  const query = url.includes('?') ? url.slice(url.indexOf('?') + 1).split('#')[0]! : '';
  const params = new URLSearchParams(query);
  const result: AuthReturn = {};
  for (const key of ['code', 'error', 'github'] as const) {
    const value = params.get(key);
    if (value) result[key] = value;
  }
  return result;
}

/** Opens the in-app browser; resolves with what the server sent back, or null if closed. */
export async function openGithub(startUrl: string, returnTo: string): Promise<AuthReturn | null> {
  const result = await WebBrowser.openAuthSessionAsync(startUrl, returnTo);
  return result.type === 'success' ? parseAuthReturn(result.url) : null;
}

export const GITHUB_CONNECT_MESSAGES: Record<string, { text: string; ok: boolean }> = {
  connected: { text: 'GitHub connected. You can analyze private repositories now.', ok: true },
  'no-access': {
    text: 'GitHub didn’t grant repository access, so nothing was connected.',
    ok: false,
  },
  taken: {
    text: 'That GitHub account is already linked to another Codebase Onboarder account.',
    ok: false,
  },
  expired: { text: 'That took too long. Try connecting again.', ok: false },
  failed: { text: 'GitHub didn’t finish connecting. Try again.', ok: false },
};
