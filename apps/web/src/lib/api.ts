import { createApiClient, createStreamClient } from '@onboarder/shared';

/** Same-origin client: Vite proxies /api and /healthz to the API in development. */
export const api = createApiClient({ baseUrl: import.meta.env.VITE_API_BASE_URL ?? '' });

/** Streaming (Server-Sent Events) endpoints, also derived from the shared contract. */
export const streamApi = createStreamClient({ baseUrl: import.meta.env.VITE_API_BASE_URL ?? '' });
