import { STATIC_REFERENCES_NOTE, type SymbolImpactResponse } from '@onboarder/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanupFixtures, createFixtureRepo } from './helpers/fixture-repo.js';
import { createTestContext } from './helpers/test-app.js';

/** Each scenario lives in its own folder so they cannot interfere. */
const FILES: Record<string, string> = {
  // 1. a.ts uses foo; c.ts imports the same module but never uses foo; d.ts imports foo unused.
  'basic/b.ts': [
    'export function foo() {',
    '  return 1;',
    '}',
    'export function other() {',
    '  return 2;',
    '}',
  ].join('\n'),
  'basic/a.ts': [
    "import { foo } from './b';",
    'export function useFoo() {',
    '  return foo() + 1;',
    '}',
  ].join('\n'),
  'basic/c.ts': ["import { other } from './b';", 'export const value = other();'].join('\n'),
  'basic/d.ts': ["import { foo } from './b';", 'export const unused = 1;'].join('\n'),
  // Transitive: e.ts uses useFoo (distance 2); a test file uses useFoo too.
  'basic/e.ts': [
    "import { useFoo } from './a';",
    'export function twice() {',
    '  return useFoo() * 2;',
    '}',
  ].join('\n'),
  'basic/a.test.ts': [
    "import { useFoo } from './a';",
    "test('useFoo', () => {",
    '  expect(useFoo()).toBe(2);',
    '});',
  ].join('\n'),

  // 2. Re-export chain: impl.ts -> mid.ts (export { greet }) -> index.ts (export *) -> user.ts.
  'chain/impl.ts': ['export function greet(name: string) {', '  return `hi ${name}`;', '}'].join(
    '\n',
  ),
  'chain/mid.ts': "export { greet } from './impl';\n",
  'chain/index.ts': "export * from './mid';\n",
  'chain/user.ts': [
    "import { greet } from './index';",
    'export function welcome() {',
    "  return greet('ann');",
    '}',
  ].join('\n'),

  // 3. Default export, used under another name.
  'def/logger.ts': [
    'export default function log(message: string) {',
    '  console.log(message);',
    '}',
  ].join('\n'),
  'def/app.ts': [
    "import writeLog from './logger';",
    'export function start() {',
    "  writeLog('started');",
    '}',
  ].join('\n'),

  // 4. Renamed import.
  'ren/math.ts': ['export function add(a: number, b: number) {', '  return a + b;', '}'].join('\n'),
  'ren/calc.ts': [
    "import { add as plus } from './math';",
    'export function total(xs: number[]) {',
    '  return xs.reduce(plus, 0);',
    '}',
  ].join('\n'),

  // 5. Circular import: ping uses pong, pong uses ping.
  'cyc/ping.ts': [
    "import { pong } from './pong';",
    'export function ping(n: number): number {',
    '  return n <= 0 ? 0 : pong(n - 1);',
    '}',
  ].join('\n'),
  'cyc/pong.ts': [
    "import { ping } from './ping';",
    'export function pong(n: number): number {',
    '  return n <= 0 ? 1 : ping(n - 1);',
    '}',
  ].join('\n'),

  // 6. Endpoint handler registered at the top level of a router file; same-file helper use.
  'api/handlers.ts': [
    'function format(n: number) {',
    '  return String(n);',
    '}',
    'export function listNotes(req: unknown, res: { json(x: unknown): void }) {',
    '  res.json(format(1));',
    '}',
  ].join('\n'),
  'api/routes.ts': [
    "import express from 'express';",
    "import { listNotes } from './handlers';",
    'export const router = express.Router();',
    "router.get('/notes', listNotes);",
  ].join('\n'),

  // 7. Lexical-only language.
  'lib/tool.rb': ['def helper', '  42', 'end'].join('\n'),
};

let ctx: ReturnType<typeof createTestContext>;
let id: string;

beforeAll(async () => {
  const repo = createFixtureRepo(FILES);
  ctx = createTestContext({ cloneUrlFor: () => repo.url });
  id = ctx.analyses.submit({ url: 'https://github.com/acme/symbols' });
  await ctx.analyses.queue.onIdle();
  expect(ctx.analyses.status(id)?.stage).toBe('ready');
}, 60_000);

afterAll(async () => {
  await ctx.close();
  cleanupFixtures();
});

async function impact(path: string, symbol: string, maxDepth?: number) {
  const res = await request(ctx.app)
    .get(`/api/repositories/${id}/symbol-impact`)
    .query({ path, symbol, ...(maxDepth ? { maxDepth } : {}) })
    .expect(200);
  return res.body as SymbolImpactResponse;
}
const ids = (r: SymbolImpactResponse) => r.dependents.map((d) => d.id);

describe('symbol impact', () => {
  it('counts only files that use the symbol, with lines, and follows dependents transitively', async () => {
    const r = await impact('basic/b.ts', 'foo');
    expect(r.note).toBe(STATIC_REFERENCES_NOTE);
    expect(r.support).toBe('symbol');
    expect(r.references).toEqual([
      expect.objectContaining({ path: 'basic/a.ts', line: 3, enclosingSymbol: 'useFoo' }),
    ]);
    // c.ts (imports the module, not foo) and d.ts (imports foo, never uses it) are not dependents.
    expect(ids(r)).toEqual(['basic/a.ts#useFoo', 'basic/a.test.ts#', 'basic/e.ts#twice']);
    expect(r.dependents.map((d) => d.distance)).toEqual([1, 2, 2]);
    expect(r.dependents.find((d) => d.id === 'basic/e.ts#twice')?.chain).toEqual([
      { path: 'basic/e.ts', symbol: 'twice' },
      { path: 'basic/a.ts', symbol: 'useFoo' },
      { path: 'basic/b.ts', symbol: 'foo' },
    ]);
    expect(r.dependents.find((d) => d.path === 'basic/a.test.ts')).toMatchObject({
      role: 'test',
      topLevel: true,
    });
    expect(r.safety).toMatchObject({
      dependentFiles: 3,
      directDependents: 1,
      transitiveDependents: 2,
      testFiles: ['basic/a.test.ts'],
      endpoints: [],
    });
    expect(r.blindSpots.length).toBeGreaterThan(3);
  });

  it('respects the depth limit and says when more dependents exist beyond it', async () => {
    const r = await impact('basic/b.ts', 'foo', 1);
    expect(ids(r)).toEqual(['basic/a.ts#useFoo']);
    expect(r.moreBeyondMaxDepth).toBe(true);
    expect(r.safety?.testFiles).toEqual([]);
  });

  it('follows re-export chains to the declaring symbol and lists the barrels', async () => {
    const r = await impact('chain/impl.ts', 'greet');
    expect(r.references).toEqual([
      expect.objectContaining({ path: 'chain/user.ts', line: 3, enclosingSymbol: 'welcome' }),
    ]);
    expect(ids(r)).toEqual(['chain/user.ts#welcome']);
    expect(r.reexportedBy).toEqual([{ path: 'chain/mid.ts', line: 1 }]);
  });

  it('resolves default exports imported under another name', async () => {
    const r = await impact('def/logger.ts', 'log');
    expect(r.references).toEqual([
      expect.objectContaining({ path: 'def/app.ts', line: 3, localName: 'writeLog' }),
    ]);
    expect(ids(r)).toEqual(['def/app.ts#start']);
  });

  it('resolves renamed imports', async () => {
    const r = await impact('ren/math.ts', 'add');
    expect(r.references).toEqual([
      expect.objectContaining({ path: 'ren/calc.ts', line: 3, localName: 'plus' }),
    ]);
    expect(ids(r)).toEqual(['ren/calc.ts#total']);
  });

  it('terminates on circular imports and records the cycle edge', async () => {
    const r = await impact('cyc/ping.ts', 'ping', 10);
    expect(ids(r)).toEqual(['cyc/pong.ts#pong']);
    expect(r.edges).toEqual(
      expect.arrayContaining([
        { source: 'cyc/pong.ts#pong', target: 'cyc/ping.ts#ping', line: 3 },
        { source: 'cyc/ping.ts#ping', target: 'cyc/pong.ts#pong', line: 3 },
      ]),
    );
    expect(r.moreBeyondMaxDepth).toBe(false);
  });

  it('finds endpoint handlers and same-file uses', async () => {
    const handler = await impact('api/handlers.ts', 'listNotes');
    expect(handler.safety?.endpoints).toEqual([
      expect.objectContaining({
        method: 'GET',
        route: '/notes',
        path: 'api/routes.ts',
        direct: true,
      }),
    ]);
    expect(handler.safety?.level).toBe('high');

    const helper = await impact('api/handlers.ts', 'format');
    expect(helper.references).toEqual([
      expect.objectContaining({ path: 'api/handlers.ts', line: 5, sameFile: true }),
    ]);
    expect(ids(helper)).toEqual(['api/handlers.ts#listNotes', 'api/routes.ts#']);
    expect(helper.safety?.endpoints).toEqual([
      expect.objectContaining({ route: '/notes', direct: false }),
    ]);
  });

  it('says symbol-level impact is not available for lexical-only languages', async () => {
    const r = await impact('lib/tool.rb', 'helper');
    expect(r.support).toBe('file_only');
    expect(r.unsupportedReason).toMatch(/not available for Ruby.*File-level impact/s);
    expect(r.safety).toBeNull();
    expect(r.dependents).toEqual([]);

    const symbols = await request(ctx.app)
      .get(`/api/repositories/${id}/symbols`)
      .query({ path: 'lib/tool.rb' })
      .expect(200);
    expect(symbols.body).toMatchObject({ parser: 'lexical', symbolImpact: false });
    const ts = await request(ctx.app)
      .get(`/api/repositories/${id}/symbols`)
      .query({ path: 'basic/b.ts' })
      .expect(200);
    expect(ts.body).toMatchObject({ parser: 'typescript', symbolImpact: true });
  });

  it('validates input', async () => {
    await request(ctx.app)
      .get(`/api/repositories/${id}/symbol-impact`)
      .query({ path: 'basic/b.ts', symbol: 'nope' })
      .expect(404);
    for (const attack of [
      '../etc/passwd',
      '/etc/passwd',
      'C:\\Windows\\win.ini',
      'basic/../../x',
    ]) {
      const res = await request(ctx.app)
        .get(`/api/repositories/${id}/symbol-impact`)
        .query({ path: attack, symbol: 'x' });
      expect([400, 404]).toContain(res.status);
    }
    const raw = await request(ctx.app).get(
      `/api/repositories/${id}/symbol-impact?symbol=x&path=%2e%2e%2fsecret`,
    );
    expect([400, 404]).toContain(raw.status);
    await request(ctx.app)
      .get(`/api/repositories/${id}/symbol-impact`)
      .query({ path: 'basic/b.ts', symbol: 'foo', maxDepth: 11 })
      .expect(400);
    await request(ctx.app)
      .get(`/api/repositories/${id}/symbol-impact`)
      .query({ path: 'missing.ts', symbol: 'foo' })
      .expect(404);
  });
});

describe('symbol impact: routes registered inside a dependent', () => {
  it('counts endpoints whose inline handlers are registered by code that uses the symbol', async () => {
    const repo = createFixtureRepo({
      'src/store.ts': 'export class Store {\n  all() {\n    return [];\n  }\n}\n',
      'src/routes.ts': [
        "import { Router } from 'express';",
        "import { Store } from './store';",
        'export function notesRouter(store: Store) {',
        '  const router = Router();',
        "  router.get('/notes', (_req, res) => res.json(store.all()));",
        '  return router;',
        '}',
      ].join('\n'),
    });
    const local = createTestContext({ cloneUrlFor: () => repo.url });
    try {
      const analysisId = local.analyses.submit({ url: 'https://github.com/acme/routes' });
      await local.analyses.queue.onIdle();
      const res = await request(local.app)
        .get(`/api/repositories/${analysisId}/symbol-impact`)
        .query({ path: 'src/store.ts', symbol: 'Store' })
        .expect(200);
      expect(res.body.safety.endpoints).toEqual([
        expect.objectContaining({ route: '/notes', path: 'src/routes.ts', direct: false }),
      ]);
    } finally {
      await local.close();
    }
  });
});
