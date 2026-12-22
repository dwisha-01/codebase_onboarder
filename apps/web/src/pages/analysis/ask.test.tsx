import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AskResponse } from '@onboarder/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Router } from 'wouter';
import { memoryLocation } from 'wouter/memory-location';
import { AskTab, TurnView } from './ask';

const ID = '0b5d3c58-0000-4000-8000-000000000001';
const CONVO = '0b5d3c58-0000-4000-8000-0000000000c1';

const response = (over: Partial<AskResponse> = {}): AskResponse => ({
  conversationId: CONVO,
  question: 'What does saveUser do?',
  answer: '`saveUser` writes the user with `writeRow` [SOURCE 1].',
  mode: 'generated',
  intent: 'code_explanation',
  evidenceStatus: 'sufficient',
  sources: [
    {
      n: 1,
      kind: 'code',
      label: 'src/users.ts:7-9',
      path: 'src/users.ts',
      startLine: 7,
      endLine: 9,
      symbol: 'saveUser',
      chunkType: 'symbol',
      score: 0.03,
      relatedPaths: [],
    },
  ],
  excerpts: [],
  validation: {
    status: 'validated',
    issues: [],
    citedSources: [1],
    checkedPaths: 0,
    checkedIdentifiers: 2,
  },
  steps: [{ label: 'Searched the code', detail: '3 chunks' }],
  generation: {
    status: 'completed',
    model: 'fake',
    durationMs: 5,
    message: null,
    fixCommand: null,
  },
  note: 'note',
  ...over,
});

function wrap(ui: React.ReactNode, path = `/analysis/${ID}/ask`) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const location = memoryLocation({ path, record: true });
  render(
    <QueryClientProvider client={client}>
      <Router hook={location.hook}>{ui}</Router>
    </QueryClientProvider>,
  );
  return location;
}

afterEach(() => vi.unstubAllGlobals());

describe('TurnView', () => {
  it('shows a validated answer whose citations open the Files tab at the cited lines', () => {
    wrap(<TurnView analysisId={ID} response={response()} index={0} />);
    expect(screen.getByText('Validated against sources')).toBeInTheDocument();
    const citation = screen.getByRole('link', { name: 'Source 1: src/users.ts:7-9' });
    expect(citation).toHaveAttribute('href', `/analysis/${ID}/files?path=src/users.ts&line=7-9`);
    expect(screen.getByRole('link', { name: 'src/users.ts:7-9' })).toBeInTheDocument();
    expect(screen.getByText('writeRow').tagName).toBe('CODE');
  });

  it('explains a validation badge in one line when tapped', () => {
    wrap(<TurnView analysisId={ID} response={response()} index={0} />);
    const badge = screen.getByRole('button', { name: 'Validated against sources' });
    expect(badge).toHaveAttribute('aria-expanded', 'false');
    expect(badge).toHaveAccessibleDescription(/Every citation exists/);
    fireEvent.click(badge);
    expect(badge).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/Every citation exists/)).not.toHaveClass('sr-only');
  });

  it('labels paraphrases and shows excerpts plus the fix command when the model is missing', () => {
    wrap(
      <>
        <TurnView
          analysisId={ID}
          index={0}
          response={response({
            validation: {
              status: 'partial',
              issues: [
                {
                  kind: 'unsupported_identifier',
                  detail: '`flushCache` is not in the cited sources.',
                },
              ],
              citedSources: [1],
              checkedPaths: 0,
              checkedIdentifiers: 3,
            },
          })}
        />
        <TurnView
          analysisId={ID}
          index={1}
          response={response({
            mode: 'extractive',
            answer:
              'The local generation model is not installed, so here are the most relevant parts.\n- [SOURCE 1] src/users.ts lines 7-9',
            excerpts: [
              {
                n: 1,
                path: 'src/users.ts',
                startLine: 7,
                endLine: 9,
                text: 'export function saveUser() {}',
              },
            ],
            validation: {
              status: 'not_applicable',
              issues: [],
              citedSources: [],
              checkedPaths: 0,
              checkedIdentifiers: 0,
            },
            generation: {
              status: 'model_missing',
              model: 'm',
              durationMs: 0,
              message: 'The generation model is not downloaded.',
              fixCommand: 'pnpm models:download',
            },
          })}
        />
      </>,
    );
    expect(screen.getByText('Partly verified (paraphrase)')).toBeInTheDocument();
    expect(screen.getByText(/flushCache/)).toBeInTheDocument();
    expect(screen.getByText('Excerpts only')).toBeInTheDocument();
    expect(screen.getByText('export function saveUser() {}')).toBeInTheDocument();
    expect(screen.getByText('pnpm models:download')).toBeInTheDocument();
  });
});

function sseResponse(events: object[]): Response {
  const encoder = new TextEncoder();
  const text = events
    .map((e) => `event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`)
    .join('');
  return new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(text));
        controller.close();
      },
    }),
    { status: 200, headers: { 'content-type': 'text/event-stream' } },
  );
}

const indexReady = {
  analysisId: ID,
  state: 'ready',
  chunks: 10,
  embedded: 10,
  keywordOnly: 0,
  reusedFromCache: 0,
  embeddingModel: 'fake',
  reason: null,
  updatedAt: null,
};

describe('AskTab', () => {
  it('explains how to fix an unavailable index', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          ...indexReady,
          state: 'unavailable',
          reason: {
            code: 'embedding_model_missing',
            message: 'The embedding model is not downloaded.',
            fixCommand: 'pnpm models:download',
          },
        }),
      ),
    );
    wrap(<AskTab id={ID} />);
    expect(
      await screen.findByText('Ask is not available for this analysis yet'),
    ).toBeInTheDocument();
    expect(screen.getByText('The embedding model is not downloaded.')).toBeInTheDocument();
    expect(screen.getByText('pnpm models:download')).toBeInTheDocument();
  });

  it('streams an answer, then keeps it in the conversation and the URL', async () => {
    const final = response();
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/ask-index')) return Response.json(indexReady);
      if (url.endsWith('/ask/stream'))
        return sseResponse([
          { type: 'step', step: { label: 'Searched the code', detail: '3 chunks' } },
          { type: 'sources', intent: 'code_explanation', sources: final.sources },
          { type: 'token', text: '`saveUser` writes ' },
          { type: 'final', response: final },
        ]);
      throw new Error(`unexpected ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const location = wrap(<AskTab id={ID} />);

    const input = await screen.findByLabelText('Ask about this repository');
    fireEvent.change(input, { target: { value: 'What does saveUser do?' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(await screen.findByText('Validated against sources')).toBeInTheDocument();
    await waitFor(() => expect(location.history.at(-1)).toBe(`/analysis/${ID}/ask?c=${CONVO}`));
    const [, init] = fetchMock.mock.calls.find(([url]) =>
      String(url).endsWith('/ask/stream'),
    ) as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ question: 'What does saveUser do?' });
    expect(screen.getAllByText('What does saveUser do?')).toHaveLength(1);
  });

  it('sends a clicked example question and shows a stop button while it streams', async () => {
    const encoder = new TextEncoder();
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/ask-index')) return Response.json(indexReady);
      if (url.endsWith('/ask/stream'))
        // Sends one step and then stays open until the request is aborted.
        return new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(
                encoder.encode(
                  `event: step\ndata: ${JSON.stringify({ type: 'step', step: { label: 'Searched the code', detail: '' } })}\n\n`,
                ),
              );
              init?.signal?.addEventListener('abort', () =>
                controller.error(new DOMException('Aborted', 'AbortError')),
              );
            },
          }),
          { status: 200, headers: { 'content-type': 'text/event-stream' } },
        );
      throw new Error(`unexpected ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    wrap(<AskTab id={ID} />);

    const examples = await screen.findByRole('list', { name: 'Example questions' });
    fireEvent.click(within(examples).getByRole('button', { name: /What does this project do\?/ }));
    const stop = await screen.findByRole('button', { name: 'Stop generating' });
    const [, init] = fetchMock.mock.calls.find(([url]) =>
      String(url).endsWith('/ask/stream'),
    ) as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ question: 'What does this project do?' });
    fireEvent.click(stop);
    expect(await screen.findByText(/Stopped\. Ask again/)).toBeInTheDocument();
  });
});
