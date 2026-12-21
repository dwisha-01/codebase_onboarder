import { afterEach, describe, expect, it } from 'vitest';
import { collectVerificationSummary, formatVerificationSummary } from '../src/verify/summary.js';
import { cleanupFixtures, createFixtureRepo, PNG_BYTES } from './helpers/fixture-repo.js';
import { createTestContext } from './helpers/test-app.js';

const contexts: ReturnType<typeof createTestContext>[] = [];
afterEach(async () => {
  await Promise.all(contexts.splice(0).map((ctx) => ctx.close()));
  cleanupFixtures();
});

describe('verification summary (pnpm verify:analysis)', () => {
  it('summarizes files, imports, symbols, endpoints, references and run signals of a real pipeline run', async () => {
    const repo = createFixtureRepo({
      'package.json': JSON.stringify(
        {
          name: 'svc',
          engines: { node: '>=22' },
          scripts: { start: 'node src/server.js' },
          dependencies: { express: '^5' },
        },
        null,
        2,
      ),
      '.env.example': 'PORT=3000\nDB_URL=postgres://x\n',
      'src/b.ts': 'export function foo() {\n  return 1;\n}\n',
      'src/a.ts': 'import { foo } from "./b";\nimport { nope } from "left-pad";\n\nfoo();\n',
      'src/server.ts':
        "import express from 'express';\nconst app = express();\napp.post('/orders', create);\nfunction create() {}\n",
      'logo.png': PNG_BYTES,
    });
    const ctx = createTestContext({ cloneUrlFor: () => repo.url });
    contexts.push(ctx);
    const id = ctx.analyses.submit({ url: 'https://github.com/acme/svc' });
    await ctx.analyses.queue.onIdle();

    const summary = collectVerificationSummary(ctx.db, id);
    expect(summary.filesByKind).toEqual(
      expect.arrayContaining([
        { kind: 'source', count: 3 },
        { kind: 'manifest', count: 1 },
      ]),
    );
    expect(summary.omittedByReason).toEqual([{ reason: 'binary', count: 1 }]);
    expect(summary.importsByClass).toEqual(
      expect.arrayContaining([
        { classification: 'internal', count: 1 },
        { classification: 'third_party', count: 1 },
        { classification: 'unknown', count: 1 },
      ]),
    );
    expect(summary.topUnknownImports[0]).toMatchObject({
      specifier: 'left-pad',
      count: 1,
      example: 'src/a.ts:2',
    });
    expect(summary.sampleInternalImports).toEqual([
      { path: 'src/a.ts', line: 1, target: 'src/b.ts' },
    ]);
    expect(summary.sampleSymbols[0]).toMatchObject({
      name: 'foo',
      kind: 'function',
      path: 'src/b.ts',
      startLine: 1,
      endLine: 3,
      exported: true,
    });
    expect(summary.endpoints).toEqual([
      {
        method: 'POST',
        route: '/orders',
        path: 'src/server.ts',
        line: 3,
        framework: 'Express-style router',
      },
    ]);
    expect(summary.symbolReferenceCount).toBe(1);
    expect(summary.sampleSymbolReferences).toEqual([
      {
        sourceFile: 'src/a.ts',
        sourceLine: 4,
        targetFile: 'src/b.ts',
        targetSymbol: 'foo',
        reason: null,
      },
    ]);

    const text = formatVerificationSummary(summary);
    for (const expected of [
      'Repository: https://github.com/acme/svc @ main',
      'Files by category',
      'Top 10 unknown imports',
      'src/a.ts:1 -> src/b.ts',
      'exported  function  foo  src/b.ts:1-3',
      'POST    /orders  src/server.ts:3  [Express-style router]',
      'symbol_references rows: 1 (1 resolved to a symbol)',
      'src/a.ts:4 -> src/b.ts#foo',
      'start = node src/server.js  (package.json:',
      'node = >=22',
      'PORT = 3000  (.env.example:1)',
      'DB_URL  (.env.example:2)',
    ]) {
      expect(text).toContain(expected);
    }
    // Env example values are never stored, so they cannot appear in the report.
    expect(text).not.toContain('postgres://x');
  });
});
