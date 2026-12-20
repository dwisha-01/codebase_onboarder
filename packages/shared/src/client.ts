import type { z } from 'zod';
import { apiContract, type ApiContract, type EndpointDefinition } from './contract.js';
import { ErrorResponseSchema } from './schemas/common.js';

/** Thrown for non-2xx responses, network failures and responses that do not match the contract. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

type ZodInput<T> = T extends z.ZodType ? z.input<T> : never;

type ParamsInput<E> = E extends { params: z.ZodType } ? { params: ZodInput<E['params']> } : unknown;
type QueryInput<E> = E extends { query: z.ZodType } ? { query?: ZodInput<E['query']> } : unknown;
type BodyInput<E> = E extends { body: z.ZodType } ? { body: ZodInput<E['body']> } : unknown;

export type EndpointInput<E> = ParamsInput<E> & QueryInput<E> & BodyInput<E>;
export type EndpointOutput<E> = E extends { response: z.ZodType } ? z.output<E['response']> : never;

interface CallOptions {
  signal?: AbortSignal;
}

type HasRequiredInput<E> = E extends { params: z.ZodType } | { body: z.ZodType } ? true : false;

export type ClientMethod<E> =
  HasRequiredInput<E> extends true
    ? (input: EndpointInput<E> & CallOptions) => Promise<EndpointOutput<E>>
    : (input?: EndpointInput<E> & CallOptions) => Promise<EndpointOutput<E>>;

export type ApiClient = { [K in keyof ApiContract]: ClientMethod<ApiContract[K]> };

export interface ApiClientOptions {
  /** Prefix for every request, e.g. `http://localhost:3001`. Empty string means same origin. */
  baseUrl?: string;
  fetch?: typeof fetch;
}

/** Replaces `:name` segments with URL-encoded values. Throws if a parameter is missing. */
export function buildPath(path: string, params: Record<string, string> = {}): string {
  return path.replace(/:([A-Za-z0-9_]+)/g, (_match, name: string) => {
    const value = params[name];
    if (value === undefined || value === '') {
      throw new Error(`Missing path parameter "${name}" for ${path}`);
    }
    return encodeURIComponent(value);
  });
}

function buildQuery(query: Record<string, unknown> | undefined): string {
  if (!query) return '';
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null) continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

async function call(
  endpoint: EndpointDefinition,
  input: {
    params?: Record<string, string>;
    query?: Record<string, unknown>;
    body?: unknown;
  } & CallOptions,
  options: Required<ApiClientOptions>,
): Promise<unknown> {
  const url = `${options.baseUrl}${buildPath(endpoint.path, input.params)}${buildQuery(input.query)}`;
  const hasBody = endpoint.body !== undefined;

  let response: Response;
  try {
    response = await options.fetch(url, {
      method: endpoint.method,
      headers: hasBody ? { 'content-type': 'application/json' } : undefined,
      body: hasBody ? JSON.stringify(endpoint.body!.parse(input.body)) : undefined,
      signal: input.signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error;
    throw new ApiError(0, 'network_error', 'Could not reach the API server.', String(error));
  }

  const text = await response.text();
  let json: unknown = undefined;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = undefined;
    }
  }

  if (!response.ok) {
    const parsed = ErrorResponseSchema.safeParse(json);
    if (parsed.success) {
      const { code, message, details } = parsed.data.error;
      throw new ApiError(response.status, code, message, details);
    }
    throw new ApiError(
      response.status,
      'http_error',
      `Request failed with status ${response.status}.`,
    );
  }

  const parsed = endpoint.response.safeParse(json);
  if (!parsed.success) {
    throw new ApiError(
      response.status,
      'invalid_response',
      'The API returned a response that does not match the shared schema.',
      parsed.error.issues,
    );
  }
  return parsed.data;
}

/** Builds a typed client whose methods mirror `apiContract` one-to-one. */
export function createApiClient(options: ApiClientOptions = {}): ApiClient {
  const resolved: Required<ApiClientOptions> = {
    baseUrl: (options.baseUrl ?? '').replace(/\/+$/, ''),
    fetch: options.fetch ?? ((...args) => globalThis.fetch(...args)),
  };
  const client: Record<string, (input?: object) => Promise<unknown>> = {};
  for (const [name, endpoint] of Object.entries(apiContract)) {
    client[name] = (input = {}) => call(endpoint, input, resolved);
  }
  return client as unknown as ApiClient;
}
