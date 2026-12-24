import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as SecureStore from 'expo-secure-store';
import AskScreen from '@/app/analysis/[id]/(tabs)/ask';
import { citationTarget } from '@/components/answer';
import { conversationKey, writeValue } from '@/lib/storage';
import { askResponse, CONVERSATION_ID, READY_INDEX, SOURCE } from '@/test-utils/fixtures';
import { ANALYSIS_ID as ID, renderScreen } from '@/test-utils/render';
import { fakeServer, sseResponse } from '@/test-utils/server';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: '0de30000-0000-4000-8000-000000000000' }),
  useRouter: () => ({ push: mockPush, replace: jest.fn() }),
}));

const base = `/api/repositories/${ID}`;

beforeEach(() => {
  mockPush.mockClear();
  (SecureStore as unknown as { __reset: () => void }).__reset();
});

describe('Ask screen', () => {
  it('shows the exact fix when the Q&A index is unavailable', async () => {
    fakeServer({
      [`GET ${base}/ask-index`]: () => ({
        ...READY_INDEX,
        state: 'unavailable',
        reason: {
          code: 'model_missing',
          message: 'The embedding model is not installed.',
          fixCommand: 'pnpm models:download',
        },
      }),
    });
    await renderScreen(<AskScreen />);
    expect(await screen.findByText('The embedding model is not installed.')).toBeTruthy();
    expect(screen.getByText('pnpm models:download')).toBeTruthy();
    expect(screen.getByLabelText('Your question').props.editable).toBe(false);
  });

  it('streams an answer with its validation badge, opens citations, and remembers the conversation', async () => {
    fakeServer({
      [`GET ${base}/ask-index`]: () => READY_INDEX,
      [`POST ${base}/ask/stream`]: () =>
        sseResponse([
          { type: 'sources', intent: 'execution_flow', sources: [SOURCE] },
          { type: 'final', response: askResponse() },
        ]),
    });
    await renderScreen(<AskScreen />);
    await fireEvent.press(await screen.findByLabelText('Ask: How does the application start?'));
    expect(await screen.findByText('Validated against sources')).toBeTruthy();
    expect(
      screen.getByText(
        'Every citation exists and every named file and identifier appears in the cited sources.',
      ),
    ).toBeTruthy();
    await fireEvent.press(screen.getAllByLabelText('Source 1')[0]!);
    expect(mockPush).toHaveBeenCalledWith(
      `/analysis/${ID}/file?path=src%2Fserver.ts&start=10&end=24`,
    );
    await waitFor(async () =>
      expect(await SecureStore.getItemAsync(conversationKey(ID))).toBe(CONVERSATION_ID),
    );
  });

  it('restores the conversation after a restart, and shows the model fix command', async () => {
    await writeValue(conversationKey(ID), CONVERSATION_ID);
    fakeServer({
      [`GET ${base}/ask-index`]: () => READY_INDEX,
      [`GET ${base}/conversations/${CONVERSATION_ID}`]: () => ({
        conversationId: CONVERSATION_ID,
        analysisId: ID,
        expiresAt: '2030-01-01T00:00:00.000Z',
        turns: [
          askResponse({
            mode: 'extractive',
            validation: {
              status: 'not_applicable',
              issues: [],
              citedSources: [],
              checkedPaths: 0,
              checkedIdentifiers: 0,
            },
            excerpts: [
              {
                n: 1,
                path: 'src/server.ts',
                startLine: 10,
                endLine: 12,
                text: 'export function createServer() {}',
              },
            ],
            generation: {
              status: 'model_missing',
              model: 'qwen',
              durationMs: 0,
              message: 'The Ask model is not installed.',
              fixCommand: 'pnpm models:download',
            },
          }),
        ],
      }),
    });
    await renderScreen(<AskScreen />);
    expect(await screen.findByText('Excerpts only')).toBeTruthy();
    expect(screen.getByText('export function createServer() {}')).toBeTruthy();
    expect(screen.getByText('pnpm models:download')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'New conversation' })).toBeTruthy();
  });
});

describe('citation links', () => {
  it('open the cited lines, or the first file of an analysis fact', () => {
    expect(citationTarget(ID, SOURCE)).toBe(
      `/analysis/${ID}/file?path=src%2Fserver.ts&start=10&end=24`,
    );
    expect(
      citationTarget(ID, {
        ...SOURCE,
        kind: 'analysis',
        path: null,
        startLine: null,
        endLine: null,
        relatedPaths: ['a.ts', 'b.ts'],
      }),
    ).toBe(`/analysis/${ID}/file?path=a.ts`);
    expect(citationTarget(ID, { ...SOURCE, path: null, relatedPaths: [] })).toBeNull();
    expect(citationTarget(ID, undefined)).toBeNull();
  });
});
