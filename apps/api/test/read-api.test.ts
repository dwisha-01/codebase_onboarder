import fs from 'node:fs';
import path from 'node:path';
import {
  ArchitectureResponseSchema,
  DependenciesResponseSchema,
  EndpointsResponseSchema,
  FileContentResponseSchema,
  FilesResponseSchema,
  GraphResponseSchema,
  ImpactResponseSchema,
  OverviewResponseSchema,
  RecentAnalysesResponseSchema,
  SearchResponseSchema,
  STATIC_RELATIONSHIPS_NOTE,
} from '@onboarder/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { analysisDataDir } from '../src/analyses/pipeline.js';
import { cleanupFixtures, createFixtureRepo, makeTempDir } from './helpers/fixture-repo.js';
import { createTestContext } from './helpers/test-app.js';

/**
 * One analyzed fixture repository shared by the read-API tests:
 *   main.ts -> chain/a -> chain/b -> chain/c
 *   main.ts -> diamond/top -> {left, right} -> bottom
 *   cycle/x -> cycle/y -> cycle/z -> cycle/x
 *   types/p <-> types/q (type-only, not a cycle)
 *   isolated.ts (no imports either way)
 */
const FILES: Record<string, string> = {
  'package.json': JSON.stringify(
    {
      name: 'fixture',
      main: 'dist/main.js',
      scripts: { start: 'node dist/main.js' },
      dependencies: { express: '^5.0.0' },
    },
    null,
    2,
  ),
  'README.md': '# Fixture\n\nRun `pnpm start`.\n',
  'src/main.ts':
    "import express from 'express';\nimport { a } from './chain/a';\nimport { top } from './diamond/top';\nconst app = express();\napp.get('/health', (req, res) => res.send(String(a() + top())));\n",
  'src/chain/a.ts': "import { b } from './b';\nexport const a = () => b();\n",
  'src/chain/b.ts': "import { c } from './c';\nexport const b = () => c();\n",
  'src/chain/c.ts': 'export const c = () => 1;\n',
  'src/diamond/top.ts':
    "import { left } from './left';\nimport { right } from './right';\nexport const top = () => left() + right();\n",
  'src/diamond/left.ts': "import { bottom } from './bottom';\nexport const left = () => bottom;\n",
  'src/diamond/right.ts':
    "import { bottom } from './bottom';\nexport const right = () => bottom;\n",
  'src/diamond/bottom.ts': 'export const bottom = 2;\n',
  'src/cycle/x.ts': "import { y } from './y';\nexport const x = () => y;\n",
  'src/cycle/y.ts': "import { z } from './z';\nexport const y = () => z;\n",
  'src/cycle/z.ts': "import { x } from './x';\nexport const z = () => x;\n",
  'src/types/p.ts': "import type { Q } from './q';\nexport interface P { q?: Q }\n",
  'src/types/q.ts': "import type { P } from './p';\nexport interface Q { p?: P }\n",
  'src/isolated.ts': `export const isolated = true;\n// ${'x'.repeat(300)}\n`,
  'src/special.ts': 'export const weird = "foo:bar * NEAR(a b) \\"quoted\\"";\n',
};

let ctx: ReturnType<typeof createTestContext>;
let id: string;
const api = () => request(ctx.app);
const url = (suffix: string) => `/api/repositories/${id}${suffix}`;

beforeAll(async () => {
  const repo = createFixtureRepo(FILES);
  ctx = createTestContext({
    cloneUrlFor: () => repo.url,
    env: { FILE_VIEW_MAX_BYTES: '100', GRAPH_MAX_NODES: '50', GRAPH_MAX_EDGES: '100' },
  });
  id = ctx.analyses.submit({ url: 'https://github.com/acme/fixture' });
  await ctx.analyses.queue.onIdle();
  expect(ctx.analyses.status(id)?.stage).toBe('ready');
});

afterAll(async () => {
  await ctx.close();
  cleanupFixtures();
});

describe('stored graph (persisted when the job finishes)', () => {
  it('stores nodes with fan-in/fan-out, edges, cycles and entry points in SQLite', () => {
    const node = (p: string) =>
      ctx.db
        .prepare(
          'SELECT fan_in, fan_out, cycle_id, is_entry FROM graph_nodes WHERE analysis_id = ? AND path = ?',
        )
        .get(id, p);
    expect(node('src/diamond/bottom.ts')).toEqual({
      fan_in: 2,
      fan_out: 0,
      cycle_id: null,
      is_entry: 0,
    });
    expect(node('src/isolated.ts')).toEqual({ fan_in: 0, fan_out: 0, cycle_id: null, is_entry: 0 });
    expect(node('src/main.ts')).toMatchObject({ fan_in: 0, fan_out: 2, is_entry: 1 });
    expect(node('src/cycle/x.ts')).toMatchObject({ cycle_id: 1 });
    expect(
      ctx.db.prepare('SELECT size, files_json FROM graph_cycles WHERE analysis_id = ?').all(id),
    ).toEqual([
      {
        size: 3,
        files_json: JSON.stringify(['src/cycle/x.ts', 'src/cycle/y.ts', 'src/cycle/z.ts']),
      },
    ]);
  });
});

describe('GET /api/repositories and /overview', () => {
  it('lists recent analyses', async () => {
    const res = await api().get('/api/repositories?limit=5').expect(200);
    expect(RecentAnalysesResponseSchema.parse(res.body).analyses[0]).toMatchObject({
      analysisId: id,
      owner: 'acme',
      name: 'fixture',
      stage: 'ready',
    });
  });

  it('summarizes the repository with counts, technologies and entry points', async () => {
    const body = OverviewResponseSchema.parse((await api().get(url('/overview')).expect(200)).body);
    expect(body.note).toBe(STATIC_RELATIONSHIPS_NOTE);
    expect(body.counts).toMatchObject({
      sourceFiles: 15,
      endpoints: 1,
      internalEdges: 13,
      cycles: 1,
      entryPoints: 1,
    });
    expect(body.entryPoints).toEqual([
      {
        path: 'src/main.ts',
        reasons: [
          'package.json "main" (package.json)',
          'npm script "start": node dist/main.js',
          'conventional entry file name',
        ],
      },
    ]);
    expect(body.technologies.map((t) => t.name)).toContain('Express');
    expect(body.summary).toContain('acme/fixture is mainly TypeScript');
  });

  it('returns 409 while an analysis is not ready, and 404 for unknown ids', async () => {
    const pending = ctx.analyses.submit({ url: 'https://github.com/acme/pending' });
    const res = await api().get(`/api/repositories/${pending}/overview`);
    if (res.status === 409) expect(res.body.error).toMatchObject({ code: 'analysis_not_ready' });
    await ctx.analyses.queue.onIdle();
    await api().get('/api/repositories/3f2b6c1e-0000-4000-8000-000000000000/graph').expect(404);
  });
});

describe('Phase 5 additions', () => {
  it('overview scope: "app" (default) covers application source only, "all" every file', async () => {
    const app = OverviewResponseSchema.parse((await api().get(url('/overview'))).body);
    expect(app.scope).toBe('app');
    expect(app.counts).toMatchObject({
      files: 15,
      sourceFiles: 15,
      internalImports: 13,
      thirdPartyImports: 1,
      standardLibraryImports: 0,
      unknownImports: 0,
    });
    expect(app.summary).toContain('tests, examples, docs and config excluded');
    const all = OverviewResponseSchema.parse((await api().get(url('/overview?scope=all'))).body);
    expect(all.counts.files).toBe(17);
    expect(all.filesByRole).toEqual([
      { role: 'app', count: 15 },
      { role: 'config', count: 1 },
      { role: 'docs', count: 1 },
    ]);
    await api().get(url('/overview?scope=everything')).expect(400);
  });

  it('files and search results carry a role', async () => {
    const files = FilesResponseSchema.parse((await api().get(url('/files'))).body);
    expect(files.files.find((f) => f.path === 'README.md')?.role).toBe('docs');
    expect(files.files.find((f) => f.path === 'src/main.ts')?.role).toBe('app');
    const search = SearchResponseSchema.parse((await api().get(url('/search?q=Fixture'))).body);
    expect(search.contentMatches.find((m) => m.path === 'README.md')?.role).toBe('docs');
  });

  it('dependencies list internal imports as source file:line -> target', async () => {
    const body = DependenciesResponseSchema.parse((await api().get(url('/dependencies'))).body);
    expect(body.internalImports.slice(0, 2)).toEqual([
      {
        path: 'src/chain/a.ts',
        line: 1,
        specifier: './b',
        target: 'src/chain/b.ts',
        typeOnly: false,
      },
      {
        path: 'src/chain/b.ts',
        line: 1,
        specifier: './c',
        target: 'src/chain/c.ts',
        typeOnly: false,
      },
    ]);
    expect(body.internalImports.find((i) => i.path === 'src/types/p.ts')).toMatchObject({
      target: 'src/types/q.ts',
      typeOnly: true,
    });
    expect(body.internalImportsTruncated).toBe(false);
  });

  it('read APIs open once graph data is stored (from "chunking"), before embeddings are ready', async () => {
    ctx.store.setStage(id, 'chunking', 0.6);
    try {
      await api().get(url('/overview')).expect(200);
      ctx.store.setStage(id, 'graphing', 0.55);
      const res = await api().get(url('/overview')).expect(409);
      expect(res.body.error).toMatchObject({
        code: 'analysis_not_ready',
        details: { stage: 'graphing' },
      });
    } finally {
      ctx.store.markReady(id);
    }
  });
});

describe('GET /graph', () => {
  it('returns every node and edge with the static-relationships note when under the caps', async () => {
    const body = GraphResponseSchema.parse((await api().get(url('/graph'))).body);
    expect(body.note).toBe(STATIC_RELATIONSHIPS_NOTE);
    expect(body.truncated).toBe(false);
    expect(body.totals).toEqual({ nodes: 15, edges: 13 });
    expect(body.nodes.find((n) => n.path === 'src/isolated.ts')).toMatchObject({
      fanIn: 0,
      fanOut: 0,
    });
    expect(body.edges.filter((e) => e.typeOnly).map((e) => `${e.source}->${e.target}`)).toEqual([
      'src/types/p.ts->src/types/q.ts',
      'src/types/q.ts->src/types/p.ts',
    ]);
    expect(body.cycles).toEqual([
      { id: 1, size: 3, files: ['src/cycle/x.ts', 'src/cycle/y.ts', 'src/cycle/z.ts'] },
    ]);
  });

  it('filters by directory, language and minimum fan-in', async () => {
    const dir = GraphResponseSchema.parse(
      (await api().get(url('/graph?directory=src/diamond'))).body,
    );
    expect(dir.nodes.map((n) => n.path)).toEqual([
      'src/diamond/bottom.ts',
      'src/diamond/left.ts',
      'src/diamond/right.ts',
      'src/diamond/top.ts',
    ]);
    expect(dir.edges).toHaveLength(4);
    expect(dir.matched).toEqual({ nodes: 4, edges: 4 });

    const fanIn = GraphResponseSchema.parse((await api().get(url('/graph?minFanIn=2'))).body);
    expect(fanIn.nodes.map((n) => n.path)).toEqual(['src/diamond/bottom.ts']);

    const none = GraphResponseSchema.parse((await api().get(url('/graph?language=python'))).body);
    expect(none.nodes).toEqual([]);
  });

  it('caps nodes and edges and says truncated: true', async () => {
    const body = GraphResponseSchema.parse(
      (await api().get(url('/graph?maxNodes=3&maxEdges=1'))).body,
    );
    expect(body.nodes).toHaveLength(3);
    expect(body.edges.length).toBeLessThanOrEqual(1);
    expect(body.truncated).toBe(true);
    expect(body.matched.nodes).toBe(15);
    expect(body.limits).toEqual({ maxNodes: 3, maxEdges: 1 });
    // A larger request than the server cap is clamped to the cap.
    const clamped = GraphResponseSchema.parse(
      (await api().get(url('/graph?maxNodes=100000'))).body,
    );
    expect(clamped.limits.maxNodes).toBe(50);
  });

  it('focuses on one file and its neighbours within a depth', async () => {
    const body = GraphResponseSchema.parse(
      (await api().get(url('/graph?focus=src/chain/b.ts&depth=1'))).body,
    );
    expect(body.nodes.map((n) => n.path)).toEqual([
      'src/chain/a.ts',
      'src/chain/b.ts',
      'src/chain/c.ts',
    ]);
    await api().get(url('/graph?focus=src/nope.ts')).expect(404);
  });
});

describe('GET /impact', () => {
  it('returns affected files with distance and import chain (default maxDepth 3)', async () => {
    const body = ImpactResponseSchema.parse(
      (await api().get(url('/impact?path=src/chain/c.ts'))).body,
    );
    expect(body).toMatchObject({
      note: STATIC_RELATIONSHIPS_NOTE,
      target: 'src/chain/c.ts',
      maxDepth: 3,
      moreBeyondMaxDepth: false,
    });
    expect(body.affected).toEqual([
      { path: 'src/chain/b.ts', distance: 1, chain: ['src/chain/b.ts', 'src/chain/c.ts'] },
      {
        path: 'src/chain/a.ts',
        distance: 2,
        chain: ['src/chain/a.ts', 'src/chain/b.ts', 'src/chain/c.ts'],
      },
      {
        path: 'src/main.ts',
        distance: 3,
        chain: ['src/main.ts', 'src/chain/a.ts', 'src/chain/b.ts', 'src/chain/c.ts'],
      },
    ]);
  });

  it('handles a diamond, a cycle and an isolated file', async () => {
    const diamond = ImpactResponseSchema.parse(
      (await api().get(url('/impact?path=src/diamond/bottom.ts&maxDepth=10'))).body,
    );
    expect(diamond.affected.map((a) => [a.path, a.distance])).toEqual([
      ['src/diamond/left.ts', 1],
      ['src/diamond/right.ts', 1],
      ['src/diamond/top.ts', 2],
      ['src/main.ts', 3],
    ]);
    const cycle = ImpactResponseSchema.parse(
      (await api().get(url('/impact?path=src/cycle/x.ts&maxDepth=10'))).body,
    );
    expect(cycle.affected.map((a) => a.path)).toEqual(['src/cycle/z.ts', 'src/cycle/y.ts']);
    const isolated = ImpactResponseSchema.parse(
      (await api().get(url('/impact?path=src/isolated.ts'))).body,
    );
    expect(isolated.affected).toEqual([]);
  });

  it('validates maxDepth (1-10) and the path', async () => {
    const shallow = ImpactResponseSchema.parse(
      (await api().get(url('/impact?path=src/chain/c.ts&maxDepth=1'))).body,
    );
    expect(shallow.affected).toHaveLength(1);
    expect(shallow.moreBeyondMaxDepth).toBe(true);
    await api().get(url('/impact?path=src/chain/c.ts&maxDepth=11')).expect(400);
    await api().get(url('/impact?path=src/chain/c.ts&maxDepth=0')).expect(400);
    await api().get(url('/impact?path=../etc/passwd')).expect(400);
    await api().get(url('/impact?path=README.md')).expect(404);
  });
});

describe('GET /files and /files/content', () => {
  it('lists files with parse status', async () => {
    const body = FilesResponseSchema.parse((await api().get(url('/files'))).body);
    expect(body.files.find((f) => f.path === 'src/main.ts')).toMatchObject({
      kind: 'source',
      parser: 'typescript',
      parseStatus: 'parsed',
      textRetained: true,
    });
  });

  it('returns file text, capped at FILE_VIEW_MAX_BYTES with truncated: true', async () => {
    const small = FileContentResponseSchema.parse(
      (await api().get(url('/files/content?path=src/chain/c.ts')).expect(200)).body,
    );
    expect(small).toMatchObject({
      text: 'export const c = () => 1;\n',
      source: 'full',
      truncated: false,
      maxBytes: 100,
    });
    const big = FileContentResponseSchema.parse(
      (await api().get(url('/files/content?path=src/isolated.ts')).expect(200)).body,
    );
    expect(big.truncated).toBe(true);
    expect(Buffer.byteLength(big.text)).toBe(100);
    expect(big.sizeBytes).toBeGreaterThan(300);
  });

  it.each([
    ['parent directory', '../package.json'],
    ['nested parent directory', 'src/../../etc/passwd'],
    ['encoded dots', '%2e%2e%2fpackage.json'],
    ['double-encoded dots', '%252e%252e%252fpackage.json'],
    ['absolute POSIX path', '/etc/passwd'],
    ['Windows drive path', 'C:%5CWindows%5Cwin.ini'],
    ['Windows backslashes', 'src%5C..%5C..%5Csecret.txt'],
    ['UNC path', '%5C%5Cserver%5Cshare'],
    ['NUL byte', 'src/main.ts%00.png'],
    ['dot segment', './src/main.ts'],
    ['empty segment', 'src//main.ts'],
  ])('rejects %s', async (_label, encodedPath) => {
    const res = await api().get(url(`/files/content?path=${encodedPath}`));
    expect([400, 404]).toContain(res.status);
    expect(res.body.text).toBeUndefined();
  });

  it('only serves paths that belong to the analysis', async () => {
    const res = await api().get(url('/files/content?path=src/does-not-exist.ts')).expect(404);
    expect(res.body.error.code).toBe('file_not_found');
  });

  it.skipIf(process.platform === 'win32')(
    'refuses to follow a symlink planted in the retained files',
    async () => {
      const outside = path.join(makeTempDir('outside-'), 'secret.txt');
      fs.writeFileSync(outside, 'TOP SECRET');
      const retained = path.join(analysisDataDir(ctx.config, id), 'files', 'src', 'chain', 'b.ts');
      const backup = fs.readFileSync(retained);
      fs.rmSync(retained);
      fs.symlinkSync(outside, retained);
      try {
        const res = await api().get(url('/files/content?path=src/chain/b.ts')).expect(400);
        expect(res.body.error.code).toBe('unsafe_path');
        expect(JSON.stringify(res.body)).not.toContain('TOP SECRET');
      } finally {
        fs.rmSync(retained);
        fs.writeFileSync(retained, backup);
      }
    },
  );
});

describe('GET /search', () => {
  it('finds content with line numbers and match ranges, and paths', async () => {
    const body = SearchResponseSchema.parse(
      (await api().get(url('/search?q=bottom')).expect(200)).body,
    );
    expect(body.pathMatches.map((m) => m.path)).toEqual(['src/diamond/bottom.ts']);
    const left = body.contentMatches.find((m) => m.path === 'src/diamond/left.ts')!;
    expect(left.lines[0]).toEqual({
      line: 1,
      text: "import { bottom } from './bottom';",
      ranges: [
        [9, 15],
        [26, 32],
      ],
    });
  });

  it.each([
    '"',
    '*',
    ':',
    'foo:bar',
    '"unbalanced',
    'NEAR(a b)',
    'a OR b AND',
    '-x',
    '^col',
    '()',
    "'; DROP TABLE files; --",
    '\\',
    '%_%',
    'content:bottom',
    '"quoted"',
  ])('handles special characters safely: %s', async (q) => {
    const res = await api().get(url('/search')).query({ q });
    expect(res.status).toBe(200);
    SearchResponseSchema.parse(res.body);
  });

  it('matches special characters literally', async () => {
    const body = SearchResponseSchema.parse(
      (await api().get(url('/search')).query({ q: '"foo:bar * NEAR("' })).body,
    );
    expect(body.contentMatches.map((m) => m.path)).toEqual(['src/special.ts']);
    const files = ctx.db
      .prepare('SELECT COUNT(*) AS n FROM files WHERE analysis_id = ?')
      .get(id) as { n: number };
    expect(files.n).toBeGreaterThan(0); // the "DROP TABLE" query above changed nothing
  });

  it('explains queries too short for substring search', async () => {
    const body = SearchResponseSchema.parse(
      (await api().get(url('/search?q=ab&mode=content'))).body,
    );
    expect(body.message).toMatch(/at least 3 characters/);
  });
});

describe('GET /dependencies, /architecture, /endpoints', () => {
  it('reports declared and used packages with the static note', async () => {
    const body = DependenciesResponseSchema.parse((await api().get(url('/dependencies'))).body);
    expect(body.note).toBe(STATIC_RELATIONSHIPS_NOTE);
    expect(body.declared[0]!.dependencies).toEqual([
      { name: 'express', version: '^5.0.0', scope: 'runtime' },
    ]);
    expect(body.external).toEqual([
      {
        packageName: 'express',
        classification: 'third_party',
        importCount: 1,
        fileCount: 1,
        sampleFiles: ['src/main.ts'],
      },
    ]);
    expect(body.internal).toMatchObject({ edges: 13 });
  });

  it('reports layers, directory groups and entry points', async () => {
    const body = ArchitectureResponseSchema.parse((await api().get(url('/architecture'))).body);
    expect(body.note).toBe(STATIC_RELATIONSHIPS_NOTE);
    expect(body.layers.find((l) => l.layer === 'routes')).toMatchObject({
      files: ['src/main.ts'],
      evidence: ['defines HTTP endpoints'],
    });
    expect(body.groups.map((g) => g.group)).toEqual(
      expect.arrayContaining(['src/chain', 'src/diamond', 'src/cycle']),
    );
    expect(body.entryPoints.map((e) => e.path)).toEqual(['src/main.ts']);
  });

  it('lists endpoints', async () => {
    const body = EndpointsResponseSchema.parse((await api().get(url('/endpoints'))).body);
    expect(body.endpoints).toEqual([
      {
        method: 'GET',
        route: '/health',
        path: 'src/main.ts',
        line: 5,
        framework: 'Express-style router',
        handler: null,
      },
    ]);
  });
});
