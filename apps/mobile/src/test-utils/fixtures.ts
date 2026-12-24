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

export const OVERVIEW = {
  note: 'Detected static relationships, not runtime behavior.',
  analysis: {
    analysisId: '0de30000-0000-4000-8000-000000000000',
    repoUrl: 'https://github.com/acme/notes',
    owner: 'acme',
    name: 'notes',
    requestedRef: null,
    resolvedRef: 'main',
    commitSha: 'abc',
    stage: 'ready',
    createdAt: '2026-12-01T00:00:00.000Z',
  },
  scope: 'app',
  summary: 'A small notes API.',
  counts: {
    files: 2,
    sourceFiles: 2,
    omittedFiles: 0,
    lines: 20,
    symbols: 3,
    exportedSymbols: 2,
    endpoints: 1,
    imports: 2,
    internalImports: 1,
    thirdPartyImports: 1,
    standardLibraryImports: 0,
    unknownImports: 0,
    internalEdges: 1,
    cycles: 0,
    entryPoints: 1,
  },
  filesByKind: [],
  filesByRole: [],
  languages: [{ language: 'TypeScript', files: 2, lines: 20 }],
  technologies: [],
  entryPoints: [{ path: 'src/main.ts', reasons: ['package.json main'] }],
  runSignals: [],
  startHere: { mostConnected: [], endpoints: [] },
  scan: { truncatedBy: null, omittedByReason: {} },
};
