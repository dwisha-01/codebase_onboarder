import type { AskResponse, AskSource } from '@onboarder/shared';

export const CONVERSATION_ID = '11111111-1111-4111-8111-111111111111';

export const SOURCE: AskSource = {
  n: 1,
  kind: 'code',
  label: 'createServer',
  path: 'src/server.ts',
  startLine: 10,
  endLine: 24,
  symbol: 'createServer',
  chunkType: 'symbol',
  score: 0.8,
  relatedPaths: [],
};

export function askResponse(overrides: Partial<AskResponse> = {}): AskResponse {
  return {
    conversationId: CONVERSATION_ID,
    question: 'How does the application start?',
    answer: 'It calls `createServer` in src/server.ts [SOURCE 1].',
    mode: 'generated',
    intent: 'execution_flow',
    evidenceStatus: 'sufficient',
    sources: [SOURCE],
    excerpts: [],
    validation: {
      status: 'validated',
      issues: [],
      citedSources: [1],
      checkedPaths: 1,
      checkedIdentifiers: 1,
    },
    steps: [{ label: 'Searched the code', detail: '' }],
    generation: {
      status: 'completed',
      model: 'qwen',
      durationMs: 900,
      message: null,
      fixCommand: null,
    },
    note: '',
    ...overrides,
  };
}

export const READY_INDEX = {
  analysisId: '0de30000-0000-4000-8000-000000000000',
  state: 'ready',
  chunks: 10,
  embedded: 10,
  keywordOnly: 0,
  reusedFromCache: 0,
  embeddingModel: 'jina',
  reason: null,
  updatedAt: null,
};
