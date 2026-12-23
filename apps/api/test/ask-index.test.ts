import { parseGitHubUrl, type ModelStatus } from '@onboarder/shared';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import {
  blobToVector,
  contentHash,
  embeddingText,
  searchableText,
  splitIdentifier,
  vectorToBlob,
} from '../src/indexing/index-store.js';
import { keywordQuery, reciprocalRankFusion } from '../src/indexing/retrieval.js';
import { FakeEmbeddingProvider, type EmbeddingProvider } from '../src/providers/embedding.js';
import { cleanupFixtures, createFixtureRepo } from './helpers/fixture-repo.js';
import { createTestContext } from './helpers/test-app.js';

const contexts: ReturnType<typeof createTestContext>[] = [];
afterEach(async () => {
  await Promise.all(contexts.splice(0).map((ctx) => ctx.close()));
  cleanupFixtures();
});

const FILES = {
  'README.md': '# Users service\n\nStores users in a database and exposes them over HTTP.\n',
  'src/db.ts': [
    'const rows = new Map<string, unknown>();',
    'export function findRow(id: string) {',
    '  return rows.get(id);',
    '}',
    'export function writeRow(id: string, value: unknown) {',
    '  rows.set(id, value);',
    '}',
  ].join('\n'),
  'src/users.ts': [
    "import { findRow, writeRow } from './db';",
    '',
    'export function getUserById(id: string) {',
    '  return findRow(id);',
    '}',
    '',
    'export function saveUserToDatabase(user: { id: string }) {',
    '  writeRow(user.id, user);',
    '}',
  ].join('\n'),
  'src/math.ts': 'export function addNumbers(a: number, b: number) {\n  return a + b;\n}\n',
  'package.json': JSON.stringify({ name: 'users', dependencies: { express: '^5.0.0' } }, null, 2),
  'package-lock.json': JSON.stringify({ name: 'users', lockfileVersion: 3, packages: {} }, null, 2),
};

/** Wraps the fake provider and records how many texts were embedded (queries included). */
class CountingProvider implements EmbeddingProvider {
  readonly dimensions = 64;
  texts: string[] = [];
  private readonly inner = new FakeEmbeddingProvider(64);
  constructor(readonly id = 'fake:counting:64') {}
  async embed(texts: string[]) {
    this.texts.push(...texts);
    return this.inner.embed(texts);
  }
}

const present: ModelStatus = {
  role: 'embedding',
  provider: 'transformers',
  modelId: 'jinaai/jina-embeddings-v2-base-code',
  dtype: 'q8',
  present: true,
  missingFiles: [],
  fixCommand: null,
};
const missing: ModelStatus = {
  ...present,
  present: false,
  missingFiles: ['onnx/model_quantized.onnx'],
  fixCommand: 'pnpm models:download',
};

function setup(options: Parameters<typeof createTestContext>[0] = {}) {
  const repo = createFixtureRepo(FILES);
  const ctx = createTestContext({
    cloneUrlFor: () => repo.url,
    env: { EMBEDDING_DIMENSIONS: '64' },
    ...options,
  });
  contexts.push(ctx);
  const analyze = async () => {
    const id = ctx.analyses.submit({ url: 'https://github.com/acme/users' });
    await ctx.analyses.queue.onIdle();
    return id;
  };
  return { ...ctx, analyze };
}

describe('chunking and embedding stages', () => {
  it('chunks retained files (not lock files), embeds them and marks the index ready', async () => {
    const ctx = setup();
    const id = await ctx.analyze();
    expect(ctx.analyses.status(id)?.stage).toBe('ready');

    const chunks = ctx.analyses.indexes.chunks(id);
    expect(new Set(chunks.map((c) => c.path))).toEqual(
      new Set(['README.md', 'src/db.ts', 'src/users.ts', 'src/math.ts', 'package.json']),
    );
    expect(chunks.find((c) => c.symbol === 'saveUserToDatabase')).toMatchObject({
      path: 'src/users.ts',
      startLine: 7,
      endLine: 9,
      chunkType: 'symbol',
    });
    const searchRows = ctx.db
      .prepare('SELECT COUNT(*) AS n FROM chunk_search WHERE analysis_id = ?')
      .get(id) as { n: number };
    expect(searchRows.n).toBe(chunks.length);

    // Tiny single-chunk files (src/math.ts, package.json, README.md here) are keyword-only.
    const keywordOnly = chunks.filter((c) =>
      ['src/math.ts', 'package.json', 'README.md'].includes(c.path),
    );
    const embeddedChunks = chunks.filter((c) => !keywordOnly.includes(c));
    const res = await request(ctx.app).get(`/api/repositories/${id}/ask-index`).expect(200);
    expect(res.body).toMatchObject({
      state: 'ready',
      chunks: chunks.length,
      keywordOnly: keywordOnly.length,
      embedded: new Set(embeddedChunks.map((c) => c.contentHash)).size,
      reusedFromCache: 0,
      embeddingModel: 'fake:trigram:64',
      reason: null,
    });
  });

  it('reuses cached vectors for identical text, keyed by model id', async () => {
    const provider = new CountingProvider();
    const ctx = setup({ embedding: provider, embeddingStatus: () => present });
    const first = await ctx.analyze();
    const embeddedFirst = provider.texts.length;
    expect(embeddedFirst).toBeGreaterThan(0);

    const second = await ctx.analyze();
    expect(provider.texts.length).toBe(embeddedFirst); // nothing recomputed
    expect(ctx.analyses.indexes.status(second)).toMatchObject({
      state: 'ready',
      reusedFromCache: embeddedFirst,
      embedded: embeddedFirst,
    });
    expect(ctx.analyses.indexes.status(first).state).toBe('ready');

    // Another model never reuses these vectors.
    const rows = ctx.db.prepare('SELECT DISTINCT model_id FROM embedding_cache').all();
    expect(rows).toEqual([{ model_id: 'fake:counting:64' }]);
    const allHashes = new Set(ctx.analyses.indexes.chunks(second).map((c) => c.contentHash));
    expect(ctx.analyses.indexes.missingHashes(second, 'other-model:q8').length).toBe(
      allHashes.size,
    );
  });

  it('keeps the dashboard when the embedding model is missing, then builds the index once it exists', async () => {
    let status = missing;
    const ctx = setup({ embeddingStatus: () => status });
    const id = await ctx.analyze();

    expect(ctx.analyses.status(id)?.stage).toBe('ready');
    await request(ctx.app).get(`/api/repositories/${id}/overview`).expect(200);
    const index = await request(ctx.app).get(`/api/repositories/${id}/ask-index`).expect(200);
    expect(index.body).toMatchObject({
      state: 'unavailable',
      reason: { code: 'embedding_model_missing', fixCommand: 'pnpm models:download' },
    });
    const blocked = await request(ctx.app)
      .get(`/api/repositories/${id}/semantic-search`)
      .query({ q: 'save user' })
      .expect(409);
    expect(blocked.body.error.code).toBe('ask_index_unavailable');
    expect(blocked.body.error.message).toContain('pnpm models:download');

    // Still missing: nothing to resume. Downloaded: the next start rebuilds it automatically.
    expect(ctx.analyses.resumeIndexing()).toBe(0);
    status = present;
    expect(ctx.analyses.resumeIndexing()).toBe(1);
    await ctx.analyses.indexQueue.onIdle();
    expect(ctx.analyses.indexes.status(id).state).toBe('ready');
    await request(ctx.app)
      .get(`/api/repositories/${id}/semantic-search`)
      .query({ q: 'save user' })
      .expect(200);
  });

  it('marks the index unavailable (not the analysis failed) when embedding throws', async () => {
    const broken: EmbeddingProvider = {
      id: 'broken:1',
      dimensions: 64,
      embed: async () => {
        throw new Error('ONNX session crashed');
      },
    };
    const ctx = setup({ embedding: broken, embeddingStatus: () => present });
    const id = await ctx.analyze();
    expect(ctx.analyses.status(id)?.stage).toBe('ready');
    expect(ctx.analyses.indexes.status(id)).toMatchObject({
      state: 'unavailable',
      reason: { code: 'embedding_failed', fixCommand: null },
    });
    expect(ctx.analyses.indexes.status(id).reason?.message).toContain('ONNX session crashed');
  });

  it('removes chunks when a failed analysis is reset for retry', async () => {
    const ctx = setup();
    const id = await ctx.analyze();
    expect(ctx.analyses.indexes.chunks(id).length).toBeGreaterThan(0);
    ctx.store.resetForRetry(id);
    expect(ctx.analyses.indexes.chunks(id)).toEqual([]);
    expect(ctx.analyses.indexes.status(id).state).toBe('pending');
  });
});

describe('semantic search API (hybrid retrieval)', () => {
  it('finds the right symbol with its file and line range', async () => {
    const ctx = setup();
    const id = await ctx.analyze();
    const res = await request(ctx.app)
      .get(`/api/repositories/${id}/semantic-search`)
      .query({ q: 'save a user to the database', limit: 3 })
      .expect(200);
    expect(res.body.results[0]).toMatchObject({
      path: 'src/users.ts',
      symbol: 'saveUserToDatabase',
      startLine: 7,
      endLine: 9,
      chunkType: 'symbol',
    });
    expect(res.body.results[0].keywordRank).toBe(1);
    expect(res.body.results[0].vectorRank).not.toBeNull();
    expect(res.body.results.length).toBeLessThanOrEqual(3);
    expect(res.body.note).toMatch(/reciprocal rank fusion/);
  });

  it('survives FTS syntax characters in the query', async () => {
    const ctx = setup();
    const id = await ctx.analyze();
    for (const q of ['"unbalanced', 'users* OR (', 'col:umn NEAR', '-- ; DROP TABLE chunks']) {
      await request(ctx.app)
        .get(`/api/repositories/${id}/semantic-search`)
        .query({ q })
        .expect(200);
    }
  });

  it('validates input and the analysis state', async () => {
    const ctx = setup();
    await request(ctx.app)
      .get('/api/repositories/7a1c1c1e-0000-4000-8000-000000000000/semantic-search')
      .query({ q: 'x' })
      .expect(404);
    const id = await ctx.analyze();
    await request(ctx.app)
      .get(`/api/repositories/${id}/semantic-search`)
      .query({ q: '  ' })
      .expect(400);

    const running = '11111111-1111-4111-8111-111111111111';
    ctx.store.create(running, parseGitHubUrl('https://github.com/acme/running'), null);
    ctx.store.setStage(running, 'chunking', 0.6);
    const res = await request(ctx.app)
      .get(`/api/repositories/${running}/semantic-search`)
      .query({ q: 'user' })
      .expect(409);
    expect(res.body.error.code).toBe('analysis_not_ready');
  });
});

describe('index helpers', () => {
  it('fuses ranked lists with 1/(k + rank)', () => {
    const scores = reciprocalRankFusion(
      [
        [
          { chunkId: 1, rank: 1 },
          { chunkId: 2, rank: 2 },
        ],
        [
          { chunkId: 2, rank: 1 },
          { chunkId: 3, rank: 2 },
        ],
      ],
      60,
    );
    expect(scores.get(2)).toBeCloseTo(1 / 62 + 1 / 61);
    expect(scores.get(1)).toBeCloseTo(1 / 61);
    expect(scores.get(3)).toBeCloseTo(1 / 62);
    expect(scores.get(2)! > scores.get(1)!).toBe(true);
  });

  it('builds safe keyword queries from questions', () => {
    expect(keywordQuery('How does getUserById work?')).toBe(
      '"getuserbyid" OR "get" OR "user" OR "id"',
    );
    expect(keywordQuery('what is "this"')).toBeNull();
    expect(keywordQuery('say "hi" NEAR(x)')).toBe('"say" OR "hi" OR "near"');
  });

  it('round-trips vectors through SQLite blobs and hashes the embedded text', () => {
    const vector = new Float32Array([0.5, -1.25, 3]);
    expect([...blobToVector(vectorToBlob(vector))]).toEqual([0.5, -1.25, 3]);
    const text = embeddingText({ path: 'src/a.ts', symbol: 'f', content: 'code' });
    expect(text).toBe('// file: src/a.ts | symbol: f\ncode');
    expect(contentHash(text)).toMatch(/^[0-9a-f]{64}$/);
    expect(contentHash(text)).not.toBe(
      contentHash(embeddingText({ path: 'src/b.ts', symbol: 'f', content: 'code' })),
    );
  });

  it('splits identifiers for keyword search', () => {
    expect(splitIdentifier('getUserById')).toBe('get User By Id');
    expect(splitIdentifier('parse_json_body')).toBe('parse json body');
    expect(splitIdentifier('HTTPServer')).toBe('HTTP Server');
    expect(searchableText('saveUser(x)')).toBe('saveUser(x)\nsave User');
    expect(searchableText('plain words only')).toBe('plain words only');
  });
});

describe('keyword-only chunks', () => {
  it('embeds test code, skips vectors only for tiny files, and keeps everything searchable', async () => {
    const files = {
      'src/orders.ts':
        'export function placeOrder(customer: string, items: string[]) {\n  const total = items.length * 10;\n  return { customer, items, total, status: "placed" };\n}\n',
      'src/index.ts': "export * from './orders';\n",
      'test/orders.test.ts':
        "import { placeOrder } from '../src/orders';\ndescribe('placeOrder', () => {\n  it('totals the items for a customer order', () => {\n    expect(placeOrder('ann', ['a', 'b']).total).toBe(20);\n  });\n});\n",
    };
    const provider = new CountingProvider();
    const repo = createFixtureRepo(files);
    const ctx = createTestContext({
      cloneUrlFor: () => repo.url,
      env: { EMBEDDING_DIMENSIONS: '64' },
      embedding: provider,
      embeddingStatus: () => present,
    });
    contexts.push(ctx);
    const id = ctx.analyses.submit({ url: 'https://github.com/acme/orders' });
    await ctx.analyses.queue.onIdle();
    expect(ctx.analyses.status(id)?.stage).toBe('ready');

    expect(provider.texts.some((t) => t.includes('placeOrder(customer'))).toBe(true);
    // Tests are found by meaning too; the one-line barrel file is keyword-only.
    expect(provider.texts.some((t) => t.includes('describe('))).toBe(true);
    expect(provider.texts.some((t) => t.includes("export * from './orders'"))).toBe(false);
    const status = ctx.analyses.indexes.status(id);
    expect(status.keywordOnly).toBe(1);
    expect(status.state).toBe('ready');

    const search = await request(ctx.app)
      .get(`/api/repositories/${id}/semantic-search`)
      .query({ q: 'totals the items for a customer order' })
      .expect(200);
    const hit = search.body.results.find((r: { path: string }) => r.path === 'test/orders.test.ts');
    expect(hit.vectorRank).not.toBeNull();
    expect(hit.keywordRank).not.toBeNull();
    const barrel = await request(ctx.app)
      .get(`/api/repositories/${id}/semantic-search`)
      .query({ q: "export from './orders'" })
      .expect(200);
    expect(
      barrel.body.results.find((r: { path: string }) => r.path === 'src/index.ts'),
    ).toMatchObject({ vectorRank: null });
  });
});
