import { describe, expect, it } from 'vitest';
import { groupOf, layerOf } from '../src/graph/architecture.js';
import {
  buildDependencyGraph,
  findCycles,
  type GraphFile,
  type GraphImport,
} from '../src/graph/build.js';
import { detectEntryPoints } from '../src/graph/entry-points.js';
import { impactOf } from '../src/graph/impact.js';
import { edgeTargets } from '../src/graph/stage.js';

const source = (path: string, language = 'TypeScript'): GraphFile => ({
  path,
  language,
  kind: 'source',
});
const imp = (from: string, to: string, line = 1, typeOnly = false): GraphImport => ({
  from,
  resolvedPath: to,
  line,
  typeOnly,
});
const edgePairs = (edges: { source: string; target: string }[]) =>
  edges.map((e) => `${e.source}->${e.target}`);

/** chain a->b->c, diamond top->{left,right}->bottom, cycle x->y->z->x, isolated, main -> chain + diamond. */
function fixtureGraph() {
  const files = [
    'main.ts',
    'a.ts',
    'b.ts',
    'c.ts',
    'top.ts',
    'left.ts',
    'right.ts',
    'bottom.ts',
    'x.ts',
    'y.ts',
    'z.ts',
    'isolated.ts',
  ].map((p) => source(p));
  const imports = [
    imp('main.ts', 'a.ts'),
    imp('main.ts', 'top.ts', 2),
    imp('a.ts', 'b.ts'),
    imp('b.ts', 'c.ts'),
    imp('top.ts', 'left.ts'),
    imp('top.ts', 'right.ts', 2),
    imp('left.ts', 'bottom.ts'),
    imp('right.ts', 'bottom.ts'),
    imp('x.ts', 'y.ts'),
    imp('y.ts', 'z.ts'),
    imp('z.ts', 'x.ts'),
  ];
  return buildDependencyGraph(files, imports);
}

describe('buildDependencyGraph', () => {
  it('computes fan-in and fan-out for a chain, a diamond, a cycle and an isolated file', () => {
    const graph = fixtureGraph();
    const metric = (p: string) => {
      const node = graph.nodes.find((n) => n.path === p)!;
      return [node.fanIn, node.fanOut, node.cycleId];
    };
    expect(metric('a.ts')).toEqual([1, 1, null]);
    expect(metric('c.ts')).toEqual([1, 0, null]);
    expect(metric('top.ts')).toEqual([1, 2, null]);
    expect(metric('bottom.ts')).toEqual([2, 0, null]);
    expect(metric('x.ts')).toEqual([1, 1, 1]);
    expect(metric('isolated.ts')).toEqual([0, 0, null]);
    expect(metric('main.ts')).toEqual([0, 2, null]);
    expect(graph.cycles).toEqual([['x.ts', 'y.ts', 'z.ts']]);
    expect(graph.edges).toHaveLength(11);
  });

  it('merges repeated imports into one edge, ignores self-imports and unknown targets', () => {
    const graph = buildDependencyGraph(
      [source('a.ts'), source('b.ts')],
      [
        imp('a.ts', 'b.ts', 5),
        imp('a.ts', 'b.ts', 2),
        imp('a.ts', 'a.ts'),
        imp('a.ts', 'missing.ts'),
      ],
    );
    expect(graph.edges).toEqual([
      { source: 'a.ts', target: 'b.ts', importCount: 2, line: 2, typeOnly: false },
    ]);
  });

  it('keeps type-only edges in the graph but not in cycles', () => {
    const graph = buildDependencyGraph(
      [source('p.ts'), source('q.ts')],
      [imp('p.ts', 'q.ts', 1, true), imp('q.ts', 'p.ts', 1, true)],
    );
    expect(graph.edges.map((e) => e.typeOnly)).toEqual([true, true]);
    expect(graph.cycles).toEqual([]);
    // A runtime import plus a type-only import on the same edge is a runtime edge.
    const mixed = buildDependencyGraph(
      [source('p.ts'), source('q.ts')],
      [imp('p.ts', 'q.ts', 1, true), imp('p.ts', 'q.ts', 2, false), imp('q.ts', 'p.ts')],
    );
    expect(mixed.cycles).toEqual([['p.ts', 'q.ts']]);
  });

  it('expands Go package (directory) imports to the non-test files of that package', () => {
    const graph = buildDependencyGraph(
      [
        source('main.go', 'Go'),
        source('store/a.go', 'Go'),
        source('store/b.go', 'Go'),
        source('store/a_test.go', 'Go'),
      ],
      [imp('main.go', 'store/')],
    );
    expect(edgePairs(graph.edges)).toEqual(['main.go->store/a.go', 'main.go->store/b.go']);
  });

  it('finds nested and self-contained cycles without recursion limits', () => {
    const many = Array.from({ length: 20_000 }, (_, i) => `f${i}`);
    const longChain = many.map((n, i) => ({ source: n, target: many[(i + 1) % many.length]! }));
    expect(findCycles(many, longChain)[0]).toHaveLength(20_000);
    expect(
      findCycles(
        ['a', 'b', 'c', 'd'],
        [
          { source: 'a', target: 'b' },
          { source: 'b', target: 'a' },
          { source: 'c', target: 'd' },
          { source: 'd', target: 'c' },
        ],
      ),
    ).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
  });
});

describe('impactOf (reverse BFS)', () => {
  const { edges } = fixtureGraph();

  it('chain: returns each importer with its distance and import path chain', () => {
    expect(impactOf('c.ts', edges, 3)).toEqual({
      affected: [
        { path: 'b.ts', distance: 1, chain: ['b.ts', 'c.ts'] },
        { path: 'a.ts', distance: 2, chain: ['a.ts', 'b.ts', 'c.ts'] },
        { path: 'main.ts', distance: 3, chain: ['main.ts', 'a.ts', 'b.ts', 'c.ts'] },
      ],
      moreBeyondMaxDepth: false,
    });
  });

  it('respects maxDepth and reports when more files lie beyond it', () => {
    const result = impactOf('c.ts', edges, 1);
    expect(result.affected.map((a) => a.path)).toEqual(['b.ts']);
    expect(result.moreBeyondMaxDepth).toBe(true);
  });

  it('diamond: each file appears once at its shortest distance', () => {
    const result = impactOf('bottom.ts', edges, 10);
    expect(result.affected.map((a) => [a.path, a.distance])).toEqual([
      ['left.ts', 1],
      ['right.ts', 1],
      ['top.ts', 2],
      ['main.ts', 3],
    ]);
    expect(result.affected.find((a) => a.path === 'top.ts')!.chain).toEqual([
      'top.ts',
      'left.ts',
      'bottom.ts',
    ]);
  });

  it('cycle: terminates and never lists the target itself', () => {
    const result = impactOf('x.ts', edges, 10);
    expect(result.affected).toEqual([
      { path: 'z.ts', distance: 1, chain: ['z.ts', 'x.ts'] },
      { path: 'y.ts', distance: 2, chain: ['y.ts', 'z.ts', 'x.ts'] },
    ]);
    expect(result.moreBeyondMaxDepth).toBe(false);
  });

  it('isolated file and entry point: nothing imports them', () => {
    expect(impactOf('isolated.ts', edges, 3)).toEqual({ affected: [], moreBeyondMaxDepth: false });
    expect(impactOf('main.ts', edges, 3).affected).toEqual([]);
  });
});

describe('detectEntryPoints', () => {
  const base = {
    sources: [] as {
      path: string;
      language: string | null;
      packageName: string | null;
      symbols: { name: string; kind: string; parent: string | null }[];
    }[],
    runSignals: [],
    manifests: [],
    packageJsons: new Map<string, Record<string, unknown>>(),
  };

  it('uses package.json main (dist mapped back to src), bin and npm scripts', () => {
    const entries = detectEntryPoints({
      ...base,
      filePaths: new Set(['src/index.ts', 'bin/cli.js', 'scripts/seed.ts', 'src/lib.ts']),
      packageJsons: new Map([
        ['package.json', { main: 'dist/index.js', bin: { tool: './bin/cli.js' } }],
      ]),
      runSignals: [
        {
          kind: 'script',
          name: 'seed',
          value: 'tsx scripts/seed.ts --force',
          path: 'package.json',
          line: 5,
        },
      ],
    });
    expect(Object.fromEntries(entries)).toEqual({
      'src/index.ts': ['package.json "main" (package.json)', 'conventional entry file name'],
      'bin/cli.js': ['package.json bin "tool" (package.json)'],
      'scripts/seed.ts': ['npm script "seed": tsx scripts/seed.ts --force'],
    });
  });

  it('uses Dockerfile commands, Python module runners and console scripts, Go main and Java main', () => {
    const entries = detectEntryPoints({
      filePaths: new Set([
        'app/main.py',
        'worker/run.py',
        'pkg/cli.py',
        'cmd/api/main.go',
        'src/Main.java',
      ]),
      sources: [
        {
          path: 'cmd/api/main.go',
          language: 'Go',
          packageName: 'main',
          symbols: [{ name: 'main', kind: 'function', parent: null }],
        },
        {
          path: 'src/Main.java',
          language: 'Java',
          packageName: 'x',
          symbols: [{ name: 'main', kind: 'method', parent: 'Main' }],
        },
      ],
      runSignals: [
        {
          kind: 'docker_command',
          name: 'CMD',
          value: 'uvicorn app.main:app --host 0.0.0.0',
          path: 'Dockerfile',
          line: 9,
        },
        {
          kind: 'compose_command',
          name: 'worker',
          value: 'command: python -m worker.run',
          path: 'compose.yml',
          line: 4,
        },
      ],
      manifests: [
        {
          path: 'pyproject.toml',
          ecosystem: 'pypi',
          packageName: 'pkg',
          dependencies: [],
          scripts: [{ name: 'pkg', command: 'pkg.cli:main' }],
          workspaces: [],
          error: null,
        },
      ],
      packageJsons: new Map(),
    });
    expect(entries.get('app/main.py')).toEqual([
      'Dockerfile CMD: uvicorn app.main:app --host 0.0.0.0 (Dockerfile)',
    ]);
    expect(entries.get('worker/run.py')).toEqual([
      'compose command: command: python -m worker.run (compose.yml)',
    ]);
    expect(entries.get('pkg/cli.py')).toEqual(['console script "pkg" (pyproject.toml)']);
    expect(entries.get('cmd/api/main.go')).toEqual([
      'Go package main with func main()',
      'conventional entry file name',
    ]);
    expect(entries.get('src/Main.java')).toEqual(['Java class with a main method']);
  });

  it('does not treat nested index files as entry points', () => {
    const entries = detectEntryPoints({
      ...base,
      filePaths: new Set(['src/components/index.ts', 'index.ts']),
    });
    expect([...entries.keys()]).toEqual(['index.ts']);
  });
});

describe('architecture helpers', () => {
  it.each([
    ['README.md', '(root)'],
    ['docs/guide.md', 'docs'],
    ['apps/web/src/main.tsx', 'apps/web'],
    ['src/api/routes.ts', 'src/api'],
    ['src/index.ts', 'src'],
  ])('groupOf(%s) = %s', (p, group) => {
    expect(groupOf(p)).toBe(group);
  });

  it.each([
    ['src/routes/users.ts', 0, 'routes'],
    ['src/server.ts', 3, 'routes'],
    ['src/controllers/user.ts', 0, 'controllers'],
    ['src/services/billing.ts', 0, 'services'],
    ['src/userService.ts', 0, 'services'],
    ['app/models/user.py', 0, 'models'],
    ['web/components/Button.tsx', 0, 'ui'],
    ['src/App.tsx', 0, 'ui'],
    ['tests/test_app.py', 0, 'tests'],
    ['src/math.test.ts', 0, 'tests'],
    ['blog/views.py', 0, 'controllers'],
    ['src/thing.ts', 0, null],
  ])('layerOf(%s) = %s', (p, endpoints, layer) => {
    expect(layerOf(p, endpoints)?.layer ?? null).toBe(layer);
  });
});

describe('edgeTargets (Python submodule imports)', () => {
  const files = new Set(['pkg/__init__.py', 'pkg/json/__init__.py', 'pkg/util.py']);
  it('points `from . import util, json` at the submodules, not the package', () => {
    expect(
      edgeTargets(
        'Python',
        'pkg/__init__.py',
        [
          { local: 'util', imported: 'util', kind: 'named' },
          { local: 'json', imported: 'json', kind: 'named' },
        ],
        files,
      ),
    ).toEqual(['pkg/util.py', 'pkg/json/__init__.py']);
  });
  it('keeps the package when a name is defined in __init__.py', () => {
    expect(
      edgeTargets(
        'Python',
        'pkg/__init__.py',
        [
          { local: 'util', imported: 'util', kind: 'named' },
          { local: 'VERSION', imported: 'VERSION', kind: 'named' },
        ],
        files,
      ),
    ).toEqual(['pkg/util.py', 'pkg/__init__.py']);
  });
  it('leaves other languages unchanged', () => {
    expect(edgeTargets('TypeScript', 'src/index.ts', [], files)).toEqual(['src/index.ts']);
  });
});
