import { createApiClient, createStreamClient } from '@onboarder/shared';
import { apiKeyHeaders } from './api-key';

/**
 * API location comes from VITE_API_BASE_URL (e.g. https://api.example.com); empty means same
 * origin, where the Vite dev server or the bundled nginx forwards /api and /healthz to the API.
 */
export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

export const api = createApiClient({ baseUrl: API_BASE_URL, headers: apiKeyHeaders });

/** Streaming (Server-Sent Events) endpoints, also derived from the shared contract. */
export const streamApi = createStreamClient({ baseUrl: API_BASE_URL, headers: apiKeyHeaders });
