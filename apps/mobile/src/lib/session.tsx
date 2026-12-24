import { ApiError, type AuthUser, type LoginRequest, type SignupRequest } from '@onboarder/shared';
import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { createClient, createStreamingClient, type Connection } from './api';
import { githubStartUrl, makePkce, openGithub, returnUrl } from './github-auth';
import { KEYS, readValue, writeValue } from './storage';

export interface Session {
  /** False until the saved settings have been read from secure storage. */
  ready: boolean;
  serverUrl: string | null;
  apiKey: string | null;
  token: string | null;
  api: ReturnType<typeof createClient>;
  stream: ReturnType<typeof createStreamingClient>;
  saveServer: (serverUrl: string, apiKey: string | null) => Promise<void>;
  signIn: (body: LoginRequest) => Promise<AuthUser>;
  signUp: (body: SignupRequest) => Promise<AuthUser>;
  /** GitHub in an in-app browser; null when the user closed it. */
  signInWithGithub: () => Promise<AuthUser | null>;
  signOut: () => Promise<void>;
  /** Forget the token without calling the server (it was rejected as expired or unknown). */
  dropToken: () => Promise<void>;
}

const SessionContext = createContext<Session | null>(null);

/** True for the API's "you are not signed in" answers. */
export function isSignedOutError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401 && error.code !== 'invalid_credentials';
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [ready, setReady] = useState(false);
  const [connection, setConnection] = useState<Connection>({
    serverUrl: '',
    apiKey: null,
    token: null,
  });

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [serverUrl, apiKey, token] = await Promise.all([
        readValue(KEYS.serverUrl),
        readValue(KEYS.apiKey),
        readValue(KEYS.sessionToken),
      ]);
      if (cancelled) return;
      setConnection({ serverUrl: serverUrl ?? '', apiKey, token });
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const api = useMemo(() => createClient(connection), [connection]);
  const stream = useMemo(() => createStreamingClient(connection), [connection]);

  const setToken = useCallback(
    async (token: string | null) => {
      await writeValue(KEYS.sessionToken, token);
      setConnection((c) => ({ ...c, token }));
      // Cached data belongs to the previous account.
      queryClient.clear();
    },
    [queryClient],
  );

  const saveServer = useCallback(
    async (serverUrl: string, apiKey: string | null) => {
      const changed = serverUrl !== connection.serverUrl;
      await writeValue(KEYS.serverUrl, serverUrl);
      await writeValue(KEYS.apiKey, apiKey);
      // A session token only works on the server that issued it.
      if (changed) await writeValue(KEYS.sessionToken, null);
      setConnection((c) => ({ serverUrl, apiKey, token: changed ? null : c.token }));
      queryClient.clear();
    },
    [connection.serverUrl, queryClient],
  );

  const signIn = useCallback(
    async (body: LoginRequest) => {
      const result = await api.tokenLogin({ body });
      await setToken(result.token);
      return result.user;
    },
    [api, setToken],
  );

  const signUp = useCallback(
    async (body: SignupRequest) => {
      const result = await api.tokenSignup({ body });
      await setToken(result.token);
      return result.user;
    },
    [api, setToken],
  );

  const signInWithGithub = useCallback(async () => {
    const pkce = await makePkce();
    const returnTo = returnUrl();
    const back = await openGithub(
      githubStartUrl(connection.serverUrl, {
        intent: 'signin',
        challenge: pkce.challenge,
        returnTo,
      }),
      returnTo,
    );
    if (!back) return null;
    if (!back.code) throw new Error('GitHub sign-in didn’t finish. Try again.');
    const result = await api.tokenGithub({ body: { code: back.code, verifier: pkce.verifier } });
    await setToken(result.token);
    return result.user;
  }, [api, connection.serverUrl, setToken]);

  const signOut = useCallback(async () => {
    try {
      await api.logout({});
    } catch {
      // Offline or already expired: forgetting the token locally is what matters.
    }
    await setToken(null);
  }, [api, setToken]);

  const dropToken = useCallback(() => setToken(null), [setToken]);

  const value = useMemo<Session>(
    () => ({
      ready,
      serverUrl: connection.serverUrl || null,
      apiKey: connection.apiKey,
      token: connection.token,
      api,
      stream,
      saveServer,
      signIn,
      signUp,
      signInWithGithub,
      signOut,
      dropToken,
    }),
    [
      ready,
      connection,
      api,
      stream,
      saveServer,
      signIn,
      signUp,
      signInWithGithub,
      signOut,
      dropToken,
    ],
  );
  // Screens start once the saved address and token are read (a few milliseconds), so no
  // request ever goes out without them.
  return <SessionContext.Provider value={value}>{ready ? children : null}</SessionContext.Provider>;
}

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession must be used inside <SessionProvider>.');
  return session;
}
