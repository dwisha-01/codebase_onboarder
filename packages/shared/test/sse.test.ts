import { describe, expect, it, vi } from 'vitest';
import { ApiError, createStreamClient, SseParser, type AskEvent } from '../src/index.js';

describe('SseParser', () => {
  it('parses events split across chunks, CRLF, comments and multi-line data', () => {
    const parser = new SseParser();
    expect(parser.push('event: step\ndata: {"a"')).toEqual([]);
    expect(parser.push(':1}\n\n: keep-alive\n\n')).toEqual([{ event: 'step', data: '{"a":1}' }]);
    expect(parser.push('data: line one\r\ndata: line two\r\n\r\nevent: x\n\n')).toEqual([
      { event: 'message', data: 'line one\nline two' },
    ]);
  });
});

const final = {
  type: 'final',
  response: {
    conversationId: '0b5d3c58-0000-4000-8000-000000000000',
    question: 'q?',
    answer: 'a',
    mode: 'insufficient',
    intent: 'code_explanation',
    evidenceStatus: 'insufficient',
    sources: [],
    excerpts: [],
    validation: {
      status: 'not_applicable',
      issues: [],
      citedSources: [],
      checkedPaths: 0,
      checkedIdentifiers: 0,
    },
    steps: [],
    generation: { status: 'skipped', model: 'm', durationMs: 0, message: null, fixCommand: null },
    note: 'n',
  },
};

function streamResponse(chunks: string[], status = 200): Response {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
        controller.close();
      },
    }),
    { status, headers: { 'content-type': 'text/event-stream' } },
  );
}

describe('createStreamClient', () => {
  it('posts the validated body and delivers schema-checked events in order', async () => {
    const fetchMock = vi.fn(async () =>
      streamResponse([
        'event: token\ndata: {"type":"token","te',
        'xt":"Hel"}\n\nevent: token\ndata: {"type":"token","text":"lo"}\n\n',
        `event: final\ndata: ${JSON.stringify(final)}\n\n`,
      ]),
    );
    const client = createStreamClient({
      baseUrl: 'http://api',
      fetch: fetchMock as unknown as typeof fetch,
    });
    const events: AskEvent[] = [];
    await client.askStream(
      { params: { id: '0b5d3c58-0000-4000-8000-000000000000' }, body: { question: '  Why? ' } },
      (e) => events.push(e),
    );
    expect(events.map((e) => e.type)).toEqual(['token', 'token', 'final']);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://api/api/repositories/0b5d3c58-0000-4000-8000-000000000000/ask/stream');
    expect(JSON.parse(String(init.body))).toEqual({ question: 'Why?' });
  });

  it('turns JSON error responses and bad events into ApiError', async () => {
    const errorFetch = vi.fn(async () =>
      Response.json(
        { error: { code: 'ask_index_unavailable', message: 'Run pnpm models:download' } },
        { status: 409 },
      ),
    );
    const client = createStreamClient({ fetch: errorFetch as unknown as typeof fetch });
    await expect(
      client.askStream({ params: { id: 'x' }, body: { question: 'Why?' } }, () => {}),
    ).rejects.toMatchObject({ status: 409, code: 'ask_index_unavailable' });

    const badFetch = vi.fn(async () => streamResponse(['data: {"type":"nope"}\n\n']));
    const bad = createStreamClient({ fetch: badFetch as unknown as typeof fetch });
    await expect(
      bad.askStream({ params: { id: 'x' }, body: { question: 'Why?' } }, () => {}),
    ).rejects.toBeInstanceOf(ApiError);
  });
});
