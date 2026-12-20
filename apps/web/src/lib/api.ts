import { createApiClient } from '@onboarder/shared';

/** Same-origin client: Vite proxies /api and /healthz to the API in development. */
export const api = createApiClient({ baseUrl: import.meta.env.VITE_API_BASE_URL ?? '' });
