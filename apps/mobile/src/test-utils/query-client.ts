import { QueryClient } from '@tanstack/react-query';

/**
 * A query client for tests: no retries, and no cache cleanup timer (gcTime Infinity), which
 * would otherwise keep Jest running for five minutes after the tests finish.
 */
export function testQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { gcTime: Infinity },
    },
  });
}
