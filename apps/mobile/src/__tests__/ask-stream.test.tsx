import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { applyAskEvent, IDLE, useAskStream, type AskStreamState } from '@/lib/ask-stream';
import { SessionProvider } from '@/lib/session';
import { KEYS, writeValue } from '@/lib/storage';
import { askResponse, SOURCE } from '@/test-utils/fixtures';
import { testQueryClient } from '@/test-utils/query-client';
import { fakeServer, jsonError, sseResponse } from '@/test-utils/server';

const ID = '0de30000-0000-4000-8000-000000000000';

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={testQueryClient()}>
      <SessionProvider>{children}</SessionProvider>
    </QueryClientProvider>
  );
}

beforeEach(async () => {
  await writeValue(KEYS.serverUrl, 'http://10.0.0.5:5173');
  await writeValue(KEYS.sessionToken, 't'.repeat(43));
});

describe('Ask stream reader', () => {
  it('applies steps, sources, tokens and the final answer in order', () => {
    let s: AskStreamState = { ...IDLE, status: 'streaming' };
    s = applyAskEvent(s, { type: 'step', step: { label: 'Searched', detail: '' } });
    s = applyAskEvent(s, { type: 'sources', intent: 'architecture', sources: [SOURCE] });
    s = applyAskEvent(s, { type: 'token', text: 'It ' });
    s = applyAskEvent(s, { type: 'token', text: 'starts' });
    expect(s.text).toBe('It starts');
    const final = askResponse();
    s = applyAskEvent(s, { type: 'final', response: final });
    expect(s).toMatchObject({ status: 'done', text: final.answer, sources: [SOURCE] });
    expect(applyAskEvent(s, { type: 'error', error: { code: 'x', message: 'boom' } }).status).toBe(
      'error',
    );
  });

  it('streams over expo/fetch with the bearer token, and hands the final answer over', async () => {
    const final = askResponse();
    const { calls } = fakeServer({
      [`POST /api/repositories/${ID}/ask/stream`]: () =>
        sseResponse([
          { type: 'step', step: { label: 'Searched the code', detail: '' } },
          { type: 'sources', intent: 'execution_flow', sources: [SOURCE] },
          { type: 'token', text: 'It calls ' },
          { type: 'final', response: final },
        ]),
    });
    const onFinal = jest.fn();
    const { result } = await renderHook(() => useAskStream(ID, onFinal), { wrapper });
    await act(() => result.current.ask('How does it start?', null));
    await waitFor(() => expect(result.current.state.status).toBe('done'));
    expect(onFinal).toHaveBeenCalledWith(final);
    expect(result.current.state.steps).toHaveLength(1);
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers.authorization).toBe(`Bearer ${'t'.repeat(43)}`);
    expect(headers.accept).toBe('text/event-stream');
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ question: 'How does it start?' });
  });

  it('shows the server’s message when the stream is refused, and "stopped" after Stop', async () => {
    fakeServer({
      [`POST /api/repositories/${ID}/ask/stream`]: () =>
        jsonError(409, 'ask_index_unavailable', 'Ask is not available yet.'),
    });
    const { result } = await renderHook(() => useAskStream(ID, jest.fn()), { wrapper });
    await act(() => result.current.ask('Why?', null));
    expect(result.current.state.status).toBe('error');
    expect((result.current.state.error as Error).message).toBe('Ask is not available yet.');

    globalThis.fetch = jest.fn(
      (_url: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_, reject) =>
          init?.signal?.addEventListener('abort', () =>
            reject(Object.assign(new Error('aborted'), { name: 'AbortError' })),
          ),
        ),
    ) as typeof fetch;
    let pending: Promise<void> = Promise.resolve();
    await act(async () => {
      pending = result.current.ask('Why again?', null);
    });
    await act(async () => {
      result.current.stop();
      await pending;
    });
    expect(result.current.state.status).toBe('stopped');
  });
});
