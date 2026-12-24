import {
  createApiClient,
  createStreamClient,
  type ApiClient,
  type StreamClient,
} from '@onboarder/shared';
import { fetch as expoFetch } from 'expo/fetch';

export interface Connection {
  serverUrl: string;
  apiKey: string | null;
  token: string | null;
}

/** Headers for every request: the optional server API key and the session token. */
export function authHeaders(
  connection: Pick<Connection, 'apiKey' | 'token'>,
): Record<string, string> {
  const headers: Record<string, string> = {};
  if (connection.apiKey) headers['x-api-key'] = connection.apiKey;
  if (connection.token) headers.authorization = `Bearer ${connection.token}`;
  return headers;
}

/** The shared typed client pointed at the configured server. */
export function createClient(connection: Connection): ApiClient {
  return createApiClient({
    baseUrl: connection.serverUrl,
    headers: () => authHeaders(connection),
  });
}

/**
 * Streaming client for Ask. React Native's built-in fetch can't read a response as a stream;
 * `expo/fetch` can (it gives `response.body` as a ReadableStream), so no polyfill is needed.
 */
export function createStreamingClient(connection: Connection): StreamClient {
  return createStreamClient({
    baseUrl: connection.serverUrl,
    headers: () => authHeaders(connection),
    fetch: expoFetch as unknown as typeof fetch,
  });
}

/** Tries GET /healthz on an address before it is saved (Settings > Test connection). */
export function testConnection(serverUrl: string, apiKey: string | null) {
  return createClient({ serverUrl, apiKey, token: null }).health({});
}
