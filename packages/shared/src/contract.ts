import type { z } from 'zod';
import { HealthResponseSchema } from './schemas/health.js';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE';

/**
 * One HTTP endpoint. The server registers routes from these definitions and the
 * web client derives its typed methods from them, so the two cannot drift apart.
 */
export interface EndpointDefinition {
  method: HttpMethod;
  /** Express-style path with `:name` parameters, e.g. `/api/repositories/:id/status`. */
  path: string;
  params?: z.ZodType<Record<string, string>>;
  query?: z.ZodType<Record<string, unknown>>;
  body?: z.ZodType;
  response: z.ZodType;
  /** Status code on success. Defaults to 200. */
  successStatus?: number;
}

const defineEndpoint = <const E extends EndpointDefinition>(endpoint: E): E => endpoint;

export const apiContract = {
  health: defineEndpoint({
    method: 'GET',
    path: '/healthz',
    response: HealthResponseSchema,
  }),
} as const satisfies Record<string, EndpointDefinition>;

export type ApiContract = typeof apiContract;
export type EndpointName = keyof ApiContract;
