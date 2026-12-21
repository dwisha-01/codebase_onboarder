import {
  EXECUTION_FLOW_NOTE,
  FileSymbolsResponseSchema,
  FlowResponseSchema,
  GraphResponseSchema,
  ModulesResponseSchema,
  ReportResponseSchema,
  STATIC_RELATIONSHIPS_NOTE,
} from '@onboarder/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { flowFrom } from '../src/graph/flow.js';
import { buildModules, moduleOf } from '../src/graph/modules.js';
import { cell, code, reportFilename } from '../src/report/report.js';
import { cleanupFixtures, createFixtureRepo } from './helpers/fixture-repo.js';
import { GRAPH_FIXTURE_FILES } from './helpers/graph-fixture.js';
import { createTestContext } from './helpers/test-app.js';

const edge = (source: string, target: string, line = 1, typeOnly = false) => ({
  source,
  target,
  line,
  importCount: 1,
  typeOnly,
});

describe('flowFrom (static import flow)', () => {
  // main -> a -> b; main -> top -> {left, right} -> bottom; b -> main (cycle); p -> q type-only
  const edges = [
    edge('main', 'a', 1),
    edge('main', 'top', 2),
    edge('a', 'b'),
    edge('b', 'main'),
    edge('top', 'left', 1),
    edge('top', 'right', 2),
    edge('left', 'bottom'),
    edge('right', 'bottom'),
    edge('bottom', 'p', 1, true),
  ];

  it('layers files by import distance and classifies tree, cross and back edges', () => {
    const flow = flowFrom('main', edges, 5, 100);
    expect([...flow.depths]).toEqual([
      ['main', 0],
      ['a', 1],
      ['top', 1],
      ['b', 2],
      ['left', 2],
      ['right', 2],
      ['bottom', 3],
    ]);
    const kinds = Object.fromEntries(flow.edges.map((e) => [`${e.source}->${e.target}`, e.kind]));
    expect(kinds).toEqual({
      'main->a': 'tree',
      'main->top': 'tree',
      'a->b': 'tree',
      'b->main': 'back',
      'top->left': 'tree',
      'top->right': 'tree',
      'left->bottom': 'tree',
      'right->bottom': 'cross',
    });
    expect(flow.truncated).toBe(false); // the type-only import of p is not a runtime import
  });

  it('stops at the depth limit and the node cap, counting what was not followed', () => {
    const shallow = flowFrom('main', edges, 1, 100);
    expect([...shallow.depths.keys()]).toEqual(['main', 'a', 'top']);
    expect(Object.fromEntries(shallow.unexplored)).toEqual({ a: 1, top: 2 });
    expect(shallow.truncated).toBe(true);
    const capped = flowFrom('main', edges, 5, 3);
    expect(capped.depths.size).toBe(3);
    expect(capped.truncated).toBe(true);
  });
});

describe('buildModules', () => {
  it('groups by directory level and aggregates edges with their imports', () => {
    expect(moduleOf('src/a/b.ts', 1)).toBe('src');
    expect(moduleOf('src/a/b.ts', 2)).toBe('src/a');
    expect(moduleOf('src/a/b.ts', 4)).toBe('src/a');
    expect(moduleOf('main.ts', 2)).toBe('(root)');
    const files = ['main.ts', 'src/a/x.ts', 'src/a/y.ts', 'src/b/z.ts'].map((path) => ({
      path,
      language: 'TypeScript',
      fanIn: 0,
      fanOut: 0,
    }));
    const imports = [
      { source: 'main.ts', target: 'src/a/x.ts', line: 1, typeOnly: false },
      { source: 'src/a/x.ts', target: 'src/a/y.ts', line: 1, typeOnly: false },
      { source: 'src/a/x.ts', target: 'src/b/z.ts', line: 2, typeOnly: false },
      { source: 'src/a/y.ts', target: 'src/b/z.ts', line: 3, typeOnly: true },
    ];
    const { groups, edges } = buildModules(files, imports, 2, 1);
    expect(groups.map((g) => [g.id, g.fileCount, g.internalEdges])).toEqual([
      ['(root)', 1, 0],
      ['src/a', 2, 1],
      ['src/b', 1, 0],
    ]);
    expect(
      edges.map((e) => [e.source, e.target, e.count, e.imports.length, e.importsTruncated]),
    ).toEqual([
      ['src/a', 'src/b', 2, 1, true],
      ['(root)', 'src/a', 1, 1, false],
    ]);
  });
});

describe('report helpers', () => {
  it('escapes table cells and code spans', () => {
    expect(cell('a|b\nc')).toBe('a\\|b c');
    expect(code('x')).toBe('`x`');
    expect(code('a`b')).toBe('``a`b``');
    expect(reportFilename('acme', 'my repo')).toBe('acme-my-repo-report.md');
  });
});

describe('diagram and report endpoints', () => {
  let ctx: ReturnType<typeof createTestContext>;
  let id: string;
  const url = (suffix: string) => `/api/repositories/${id}${suffix}`;

  beforeAll(async () => {
    const repo = createFixtureRepo({
      ...GRAPH_FIXTURE_FILES,
      'test/main.test.ts': "import { a } from '../src/chain/a';\nexport const t = a;\n",
      'src/handler.ts':
        'export function handle(req: unknown) {\n  return req;\n}\nexport class Box {\n  open() {}\n}\n',
    });
    ctx = createTestContext({ cloneUrlFor: () => repo.url });
    id = ctx.analyses.submit({ url: 'https://github.com/acme/fixture' });
    await ctx.analyses.queue.onIdle();
    expect(ctx.analyses.status(id)?.stage).toBe('ready');
  });
  afterAll(async () => {
    await ctx.close();
    cleanupFixtures();
  });

  it('GET /graph filters by role and reports each node role', async () => {
    const all = GraphResponseSchema.parse(
      (await request(ctx.app).get(url('/graph')).expect(200)).body,
    );
    expect(all.nodes.find((n) => n.path === 'test/main.test.ts')?.role).toBe('test');
    const app = GraphResponseSchema.parse(
      (await request(ctx.app).get(url('/graph')).query({ role: 'app' }).expect(200)).body,
    );
    expect(app.nodes.some((n) => n.role !== 'app')).toBe(false);
    expect(app.matched.nodes).toBe(all.nodes.length - 1);
    expect(app.edges.some((e) => e.source === 'test/main.test.ts')).toBe(false);
    const capped = GraphResponseSchema.parse(
      (await request(ctx.app).get(url('/graph')).query({ role: 'app', maxNodes: 3 }).expect(200))
        .body,
    );
    expect(capped).toMatchObject({ truncated: true, limits: { maxNodes: 3 } });
    expect(capped.nodes).toHaveLength(3);
    await request(ctx.app).get(url('/graph')).query({ role: 'everything' }).expect(400);
  });

  it('GET /flow walks runtime imports from an entry point', async () => {
    const res = await request(ctx.app)
      .get(url('/flow'))
      .query({ entry: 'src/main.ts', depth: 3 })
      .expect(200);
    const flow = FlowResponseSchema.parse(res.body);
    expect(flow.note).toBe(STATIC_RELATIONSHIPS_NOTE);
    expect(flow.flowNote).toBe(EXECUTION_FLOW_NOTE);
    expect(flow.entryPoints.map((e) => e.path)).toContain('src/main.ts');
    expect(flow.nodes.map((n) => [n.path, n.depth])).toEqual([
      ['src/main.ts', 0],
      ['src/chain/a.ts', 1],
      ['src/diamond/top.ts', 1],
      ['src/chain/b.ts', 2],
      ['src/diamond/left.ts', 2],
      ['src/diamond/right.ts', 2],
      ['src/chain/c.ts', 3],
      ['src/diamond/bottom.ts', 3],
    ]);
    expect(flow.edges.find((e) => e.source === 'src/diamond/right.ts')?.kind).toBe('cross');
    expect(flow.truncated).toBe(false);

    const cycle = FlowResponseSchema.parse(
      (await request(ctx.app).get(url('/flow')).query({ entry: 'src/cycle/x.ts' }).expect(200))
        .body,
    );
    expect(cycle.edges.find((e) => e.source === 'src/cycle/z.ts')).toMatchObject({
      target: 'src/cycle/x.ts',
      kind: 'back',
    });
    const typeOnly = FlowResponseSchema.parse(
      (await request(ctx.app).get(url('/flow')).query({ entry: 'src/types/p.ts' }).expect(200))
        .body,
    );
    expect(typeOnly.nodes.map((n) => n.path)).toEqual(['src/types/p.ts']);

    await request(ctx.app).get(url('/flow')).query({ entry: 'src/nope.ts' }).expect(404);
    await request(ctx.app).get(url('/flow')).query({ entry: 'src/main.ts', depth: 9 }).expect(400);
    await request(ctx.app).get(url('/flow')).query({ entry: '../etc/passwd' }).expect(400);
  });

  it('GET /modules aggregates imports between directories', async () => {
    const top = ModulesResponseSchema.parse(
      (await request(ctx.app).get(url('/modules')).expect(200)).body,
    );
    expect(top.groups.map((g) => g.id)).toEqual(['src', 'test']);
    expect(top.edges).toEqual([
      {
        source: 'test',
        target: 'src',
        count: 1,
        imports: [
          { source: 'test/main.test.ts', target: 'src/chain/a.ts', line: 1, typeOnly: false },
        ],
        importsTruncated: false,
      },
    ]);
    const deeper = ModulesResponseSchema.parse(
      (await request(ctx.app).get(url('/modules')).query({ level: 2, role: 'app' }).expect(200))
        .body,
    );
    expect(deeper.groups.map((g) => [g.id, g.fileCount, g.internalEdges])).toEqual([
      ['src', 4, 0],
      ['src/chain', 3, 2],
      ['src/cycle', 3, 3],
      ['src/diamond', 4, 4],
      ['src/types', 2, 2],
    ]);
    expect(deeper.edges.map((e) => `${e.source}->${e.target}:${e.count}`).sort()).toEqual([
      'src->src/chain:1',
      'src->src/diamond:1',
    ]);
  });

  it('GET /symbols lists the symbols of one file', async () => {
    const res = FileSymbolsResponseSchema.parse(
      (await request(ctx.app).get(url('/symbols')).query({ path: 'src/handler.ts' }).expect(200))
        .body,
    );
    expect(res.symbols.map((s) => [s.name, s.kind, s.startLine, s.exported, s.parent])).toEqual([
      ['handle', 'function', 1, true, null],
      ['Box', 'class', 4, true, null],
      ['open', 'method', 5, false, 'Box'],
    ]);
    await request(ctx.app).get(url('/symbols')).query({ path: 'src/missing.ts' }).expect(404);
  });

  it('GET /report builds a Markdown report from the stored analysis', async () => {
    const res = ReportResponseSchema.parse(
      (await request(ctx.app).get(url('/report')).expect(200)).body,
    );
    expect(res.filename).toBe('acme-fixture-report.md');
    const md = res.markdown;
    for (const heading of [
      '# acme/fixture: codebase report',
      '## Overview',
      '## Languages',
      '## Technologies',
      '## Architecture',
      '## Entry points',
      '## HTTP endpoints',
      '## Dependencies',
      '## Most depended-on files (fan-in)',
      '## Import cycles',
      '## Setup and run signals',
      '## Limitations',
    ]) {
      expect(md).toContain(heading);
    }
    expect(md).toContain(`> ${STATIC_RELATIONSHIPS_NOTE}`);
    expect(md).toContain('**Express**');
    expect(md).toContain('| GET | /health | src/main.ts |');
    expect(md).toMatch(
      /Cycle \d+ \(3 files\): `src\/cycle\/x\.ts` -> `src\/cycle\/y\.ts` -> `src\/cycle\/z\.ts`/,
    );
    expect(md).toContain('| src/diamond/bottom.ts | 2 |');
    expect(md).toContain('`start`: `node dist/main.js`');
    expect(md).toContain('- `src/main.ts`:');
    expect(md).toContain('Static analysis only');
  });
});
