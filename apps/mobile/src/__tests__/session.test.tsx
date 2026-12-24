import { ApiError } from '@onboarder/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import * as SecureStore from 'expo-secure-store';
import type { ReactNode } from 'react';
import { authHeaders } from '@/lib/api';
import { isSignedOutError, SessionProvider, useSession } from '@/lib/session';
import { KEYS, writeValue } from '@/lib/storage';

const USER = { id: 'u1', name: 'Ada', email: 'ada@example.com', githubLogin: null };
const TOKEN = 'a'.repeat(43);

type Call = { url: string; init: RequestInit };
let calls: Call[];

function json(status: number, body: unknown) {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

function mockServer(handler: (url: string, init: RequestInit) => Promise<Response>) {
  globalThis.fetch = jest.fn((url: RequestInfo | URL, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    return handler(String(url), init);
  }) as typeof fetch;
}

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={client}>
      <SessionProvider>{children}</SessionProvider>
    </QueryClientProvider>
  );
}

async function setup() {
  const hook = await renderHook(() => useSession(), { wrapper });
  await waitFor(() => expect(hook.result.current.ready).toBe(true));
  return hook;
}

const header = (call: Call | undefined, name: string) =>
  (call?.init.headers as Record<string, string> | undefined)?.[name];

beforeEach(async () => {
  calls = [];
  (SecureStore as unknown as { __reset: () => void }).__reset();
  await writeValue(KEYS.serverUrl, 'http://192.168.1.20:5173');
});

describe('auth token handling', () => {
  it('builds the API key and bearer headers only when set', () => {
    expect(authHeaders({ apiKey: null, token: null })).toEqual({});
    expect(authHeaders({ apiKey: 'k'.repeat(20), token: TOKEN })).toEqual({
      'x-api-key': 'k'.repeat(20),
      authorization: `Bearer ${TOKEN}`,
    });
  });

  it('logs in with the token endpoint, keeps the token in secure storage and sends it after', async () => {
    mockServer((url) =>
      url.endsWith('/api/auth/token/login')
        ? json(200, { user: USER, token: TOKEN, expiresAt: '2030-01-01T00:00:00.000Z' })
        : json(200, { analyses: [] }),
    );
    const { result } = await setup();
    await act(() => result.current.signIn({ email: 'ada@example.com', password: 'long password' }));
    expect(calls[0]!.url).toBe('http://192.168.1.20:5173/api/auth/token/login');
    expect(header(calls[0], 'authorization')).toBeUndefined();
    expect(await SecureStore.getItemAsync(KEYS.sessionToken)).toBe(TOKEN);
    expect(result.current.token).toBe(TOKEN);

    await act(() => result.current.api.recentAnalyses({ query: { limit: 5 } }));
    expect(header(calls[1], 'authorization')).toBe(`Bearer ${TOKEN}`);
  });

  it('restores the saved token on the next launch', async () => {
    await writeValue(KEYS.sessionToken, TOKEN);
    const { result } = await setup();
    expect(result.current.token).toBe(TOKEN);
    expect(result.current.serverUrl).toBe('http://192.168.1.20:5173');
  });

  it('logs out on the server and forgets the token, even when the server is unreachable', async () => {
    await writeValue(KEYS.sessionToken, TOKEN);
    mockServer(() => Promise.reject(new TypeError('Network request failed')));
    const { result } = await setup();
    await act(() => result.current.signOut());
    expect(calls[0]!.url).toBe('http://192.168.1.20:5173/api/auth/logout');
    expect(header(calls[0], 'authorization')).toBe(`Bearer ${TOKEN}`);
    expect(await SecureStore.getItemAsync(KEYS.sessionToken)).toBeNull();
    expect(result.current.token).toBeNull();
  });

  it('drops the token when the server address changes (it only works where it was issued)', async () => {
    await writeValue(KEYS.sessionToken, TOKEN);
    const { result } = await setup();
    await act(() => result.current.saveServer('http://192.168.1.20:5173', 'k'.repeat(20)));
    expect(result.current.token).toBe(TOKEN);
    await act(() => result.current.saveServer('https://other.example.com', null));
    expect(result.current.token).toBeNull();
    expect(await SecureStore.getItemAsync(KEYS.sessionToken)).toBeNull();
    expect(await SecureStore.getItemAsync(KEYS.apiKey)).toBeNull();
  });

  it('treats 401 as signed out, but not a wrong password', () => {
    expect(isSignedOutError(new ApiError(401, 'login_required', 'Log in'))).toBe(true);
    expect(isSignedOutError(new ApiError(401, 'invalid_credentials', 'Wrong'))).toBe(false);
    expect(isSignedOutError(new ApiError(500, 'x', 'y'))).toBe(false);
  });
});
