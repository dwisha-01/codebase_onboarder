import { describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  buildPath,
  createApiClient,
  createStreamClient,
  type HealthResponse,
} from '../src/index.js';

const healthy: HealthResponse = {
  status: 'ok',
  version: '0.1.0',
  uptimeSeconds: 1,
  demoMode: false,
  storage: { ok: true, dataDir: 'C:\\data', sqliteVersion: '3.50.0', fts5: true, error: null },
  git: { ok: true, version: '2.43.0' },
  models: {
    embedding: {
      role: 'embedding',
      provider: 'fake',
      modelId: 'fake-embedding',
      dtype: 'fp32',
      present: true,
      missingFiles: [],
      fixCommand: null,
    },
    generation: {
      role: 'generation',
      provider: 'fake',
      modelId: 'fake-generation',
      dtype: 'fp32',
      present: true,
      missingFiles: [],
      fixCommand: null,
    },
  },
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('buildPath', () => {
  it('substitutes and encodes parameters', () => {
    expect(buildPath('/api/repositories/:id/status', { id: 'a b/c' })).toBe(
      '/api/repositories/a%20b%2Fc/status',
    );
  });

  it('throws when a parameter is missing', () => {
    expect(() => buildPath('/api/repositories/:id', {})).toThrow(/Missing path parameter "id"/);
  });
});

describe('createApiClient', () => {
  it('calls the contract path and returns the parsed response', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(healthy));
    const client = createApiClient({ baseUrl: 'http://localhost:3001/', fetch: fetchMock });

    await expect(client.health()).resolves.toEqual(healthy);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3001/healthz',
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('turns an error body into an ApiError with code and message', async () => {
    const client = createApiClient({
      fetch: async () =>
        jsonResponse({ error: { code: 'rate_limited', message: 'Slow down.' } }, 429),
    });

    await expect(client.health()).rejects.toMatchObject({
      name: 'ApiError',
      status: 429,
      code: 'rate_limited',
      message: 'Slow down.',
    });
  });

  it('rejects a success response that does not match the shared schema', async () => {
    const client = createApiClient({ fetch: async () => jsonResponse({ status: 'ok' }) });

    const error = await client.health().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe('invalid_response');
  });

  it('reports network failures as network_error', async () => {
    const client = createApiClient({
      fetch: async () => {
        throw new TypeError('fetch failed');
      },
    });

    await expect(client.health()).rejects.toMatchObject({ code: 'network_error', status: 0 });
  });

  it('handles a non-JSON error body', async () => {
    const client = createApiClient({
      fetch: async () => new Response('Bad Gateway', { status: 502 }),
    });

    await expect(client.health()).rejects.toMatchObject({ code: 'http_error', status: 502 });
  });
});

describe('extra headers (API key)', () => {
  it('sends headers from the options on every JSON and streaming request', async () => {
    let key = 'first-key-0000000000';
    const fetchMock = vi.fn(async () => Response.json({ analyses: [] }));
    const client = createApiClient({
      fetch: fetchMock as unknown as typeof fetch,
      headers: () => ({ 'x-api-key': key }),
    });
    await client.recentAnalyses({});
    key = 'second-key-000000000';
    await client.recentAnalyses({});
    const sent = fetchMock.mock.calls.map(
      (c) =>
        ((c as unknown as [string, RequestInit])[1].headers as Record<string, string>)['x-api-key'],
    );
    expect(sent).toEqual(['first-key-0000000000', 'second-key-000000000']);

    const streamFetch = vi.fn(async () =>
      Response.json({ error: { code: 'x', message: 'x' } }, { status: 409 }),
    );
    const stream = createStreamClient({
      fetch: streamFetch as unknown as typeof fetch,
      headers: () => ({ 'x-api-key': key }),
    });
    await expect(
      stream.askStream({ params: { id: 'a' }, body: { question: 'Why?' } }, () => {}),
    ).rejects.toThrow();
    const init = (streamFetch.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect((init.headers as Record<string, string>)['x-api-key']).toBe('second-key-000000000');
  });
});
