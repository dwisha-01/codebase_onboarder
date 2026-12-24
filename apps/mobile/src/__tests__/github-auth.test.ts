import * as Crypto from 'expo-crypto';
import { base64ToBase64Url, bytesToBase64Url } from '@/lib/base64url';
import { githubStartUrl, makePkce, parseAuthReturn } from '@/lib/github-auth';

describe('base64url', () => {
  it('matches the standard encoder for every length remainder', () => {
    for (const n of [0, 1, 2, 3, 31, 32, 33]) {
      const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 97 + 13) % 256);
      const reference = btoa(String.fromCharCode(...bytes));
      expect(bytesToBase64Url(bytes)).toBe(base64ToBase64Url(reference));
    }
    expect(base64ToBase64Url('ab+/cd==')).toBe('ab-_cd');
  });
});

describe('GitHub sign-in helpers', () => {
  it('makes a PKCE verifier and its SHA-256 challenge (what the server checks)', async () => {
    const { verifier, challenge } = await makePkce();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    // The mocked expo-crypto uses a real SHA-256 (see jest.setup.ts).
    const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier);
    expect(challenge).toBe(base64ToBase64Url(digest));
  });

  it('builds the start URLs for signing in and for connecting private repositories', () => {
    const signin = new URL(
      githubStartUrl('http://10.0.0.5:5173', {
        intent: 'signin',
        challenge: 'c'.repeat(43),
        returnTo: 'exp://10.0.0.5:8081/--/auth',
      }),
    );
    expect(signin.pathname).toBe('/api/auth/github');
    expect(Object.fromEntries(signin.searchParams)).toEqual({
      client: 'mobile',
      return: 'exp://10.0.0.5:8081/--/auth',
      challenge: 'c'.repeat(43),
    });
    const connect = new URL(
      githubStartUrl('https://x.example/sub', {
        intent: 'private',
        link: 'L',
        returnTo: 'onboarder://auth',
      }),
    );
    expect(connect.pathname).toBe('/sub/api/auth/github');
    expect(connect.searchParams.get('intent')).toBe('private');
    expect(connect.searchParams.get('link')).toBe('L');
    expect(connect.searchParams.get('challenge')).toBeNull();
  });

  it('reads what the server sent back to the app', () => {
    expect(parseAuthReturn('exp://10.0.0.5:8081/--/auth?code=abc')).toEqual({ code: 'abc' });
    expect(parseAuthReturn('onboarder://auth?github=connected#x')).toEqual({ github: 'connected' });
    expect(parseAuthReturn('onboarder://auth?error=github&other=1')).toEqual({ error: 'github' });
    expect(parseAuthReturn('onboarder://auth')).toEqual({});
  });
});
