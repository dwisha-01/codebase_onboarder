import type { z } from 'zod';
import {
  apiContract,
  streamContract,
  type ApiContract,
  type EndpointDefinition,
} from './contract.js';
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
  /** Extra headers for every request (read on each call), e.g. `{ 'x-api-key': '...' }`. */
  headers?: () => Record<string, string>;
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
      headers: { ...options.headers(), ...(hasBody ? { 'content-type': 'application/json' } : {}) },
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
    headers: options.headers ?? (() => ({})),
  };
  const client: Record<string, (input?: object) => Promise<unknown>> = {};
  for (const [name, endpoint] of Object.entries(apiContract)) {
    client[name] = (input = {}) => call(endpoint, input, resolved);
  }
  return client as unknown as ApiClient;
}

// --- Server-Sent Events --------------------------------------------------------------------------

export interface SseMessage {
  event: string;
  data: string;
}

/**
 * Incremental parser for the text/event-stream format: feed it decoded chunks in any split,
 * get complete messages back. Handles CRLF, multi-line `data:` fields and `:` comment lines.
 */
export class SseParser {
  private buffer = '';

  push(chunk: string): SseMessage[] {
    this.buffer += chunk.replace(/\r\n?/g, '\n');
    const messages: SseMessage[] = [];
    let boundary = this.buffer.indexOf('\n\n');
    while (boundary !== -1) {
      const block = this.buffer.slice(0, boundary);
      this.buffer = this.buffer.slice(boundary + 2);
      let event = 'message';
      const data: string[] = [];
      for (const line of block.split('\n')) {
        if (line === '' || line.startsWith(':')) continue;
        const colon = line.indexOf(':');
        const field = colon === -1 ? line : line.slice(0, colon);
        const value = colon === -1 ? '' : line.slice(colon + 1).replace(/^ /, '');
        if (field === 'event') event = value;
        else if (field === 'data') data.push(value);
      }
      if (data.length > 0) messages.push({ event, data: data.join('\n') });
      boundary = this.buffer.indexOf('\n\n');
    }
    return messages;
  }
}

type StreamContract = typeof streamContract;
type StreamEvent<K extends keyof StreamContract> = z.output<StreamContract[K]['event']>;

export type StreamClient = {
  [K in keyof StreamContract]: (
    input: EndpointInput<StreamContract[K]> & CallOptions,
    onEvent: (event: StreamEvent<K>) => void,
  ) => Promise<void>;
};

async function stream(
  endpoint: StreamContract[keyof StreamContract],
  input: { params?: Record<string, string>; body?: unknown } & CallOptions,
  onEvent: (event: unknown) => void,
  options: Required<ApiClientOptions>,
): Promise<void> {
  const url = `${options.baseUrl}${buildPath(endpoint.path, input.params)}`;
  let response: Response;
  try {
    response = await options.fetch(url, {
      method: endpoint.method,
      headers: {
        ...options.headers(),
        'content-type': 'application/json',
        accept: 'text/event-stream',
      },
      body: JSON.stringify(endpoint.body.parse(input.body)),
      signal: input.signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error;
    throw new ApiError(0, 'network_error', 'Could not reach the API server.', String(error));
  }
  if (!response.ok || !response.body) {
    let json: unknown;
    try {
      json = JSON.parse(await response.text());
    } catch {
      json = undefined;
    }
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

  const parser = new SseParser();
  const decoder = new TextDecoder();
  const reader = response.body.getReader();
  const emit = (text: string) => {
    for (const message of parser.push(text)) {
      let json: unknown;
      try {
        json = JSON.parse(message.data);
      } catch {
        throw new ApiError(
          response.status,
          'invalid_response',
          'The API sent an event that is not JSON.',
        );
      }
      const event = endpoint.event.safeParse(json);
      if (!event.success) {
        throw new ApiError(
          response.status,
          'invalid_response',
          'The API sent an event that does not match the shared schema.',
          event.error.issues,
        );
      }
      onEvent(event.data);
    }
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    emit(decoder.decode(value, { stream: true }));
  }
  emit(decoder.decode() + '\n\n');
}

/** Typed client for the streaming endpoints, derived from `streamContract`. */
export function createStreamClient(options: ApiClientOptions = {}): StreamClient {
  const resolved: Required<ApiClientOptions> = {
    baseUrl: (options.baseUrl ?? '').replace(/\/+$/, ''),
    fetch: options.fetch ?? ((...args) => globalThis.fetch(...args)),
    headers: options.headers ?? (() => ({})),
  };
  const client: Record<string, unknown> = {};
  for (const [name, endpoint] of Object.entries(streamContract)) {
    client[name] = (input: object, onEvent: (event: unknown) => void) =>
      stream(endpoint, input, onEvent, resolved);
  }
  return client as StreamClient;
}
