import { describe, expect, it } from 'vitest';
import { DEPENDENCIES, FLOW, GRAPH, IMPACT, LAYERED_ARCHITECTURE, MODULES } from '@/test/fixtures';
import {
  buildClusterDiagram,
  buildFlowDiagram,
  CLUSTER_THRESHOLD,
  clusterGraph,
  buildGraphDiagram,
  buildImpactDiagram,
  buildLayerDiagram,
  buildModuleDiagram,
  buildPackageDiagram,
  groupNodeId,
  impactLayers,
  MODULE_FILES_SHOWN,
  neighbours,
  packageNodeId,
  truncationText,
  withoutIsolated,
} from './diagram-views';

const byId = <T extends { id: string }>(list: T[]) =>
  Object.fromEntries(list.map((x) => [x.id, x]));

describe('dependency graph view', () => {
  it('finds direct dependencies and dependents', () => {
    expect(neighbours(GRAPH.edges, 'src/top.ts')).toEqual({
      dependencies: ['src/left.ts', 'src/right.ts'],
      dependents: ['src/main.ts'],
    });
  });

  it('explains truncation only when the server capped the result', () => {
    expect(truncationText(GRAPH)).toBeNull();
    expect(truncationText({ ...GRAPH, truncated: true, matched: { nodes: 1234, edges: 9 } })).toBe(
      'Showing 11 of 1,234 matching files, the most connected first. Refine the filters or focus on a file to see the rest.',
    );
    expect(
      truncationText({ ...GRAPH, truncated: true, matched: { nodes: 20, edges: 40 } }),
    ).toContain('and 9 of 40 imports');
  });

  it('hides files without imports, except the focused one', () => {
    expect(withoutIsolated(GRAPH)).toMatchObject({ hidden: 1 });
    expect(withoutIsolated(GRAPH).graph.nodes.some((n) => n.id === 'src/lonely.ts')).toBe(false);
    expect(withoutIsolated(GRAPH, 'src/lonely.ts').hidden).toBe(0);
  });

  it('marks entry points and cycles, and highlights a selected file with its neighbours', () => {
    const plain = buildGraphDiagram(GRAPH, { title: 't' });
    const nodes = byId(plain.nodes);
    expect(nodes['src/main.ts']).toMatchObject({
      tone: 'entry',
      label: 'main.ts',
      sublabel: 'src',
    });
    expect(nodes['src/main.ts']!.badges).toContain('entry');
    expect(nodes['src/cycle/x.ts']).toMatchObject({ tone: 'cycle' });
    expect(nodes['src/cycle/x.ts']!.badges).toContain('cycle 1');
    const edges = byId(plain.edges);
    expect(edges['src/cycle/z.ts->src/cycle/x.ts']!.tone).toBe('back');
    expect(edges['src/types/p.ts->src/types/q.ts']!.tone).toBe('typeOnly');
    expect(edges['src/main.ts->src/top.ts']!.tone).toBe('default');

    const selected = buildGraphDiagram(GRAPH, { title: 't', selected: 'src/top.ts' });
    const s = byId(selected.nodes);
    expect(s['src/top.ts']!.tone).toBe('focus');
    expect([s['src/main.ts']!.tone, s['src/left.ts']!.tone, s['src/right.ts']!.tone]).toEqual([
      'related',
      'related',
      'related',
    ]);
    expect(s['src/bottom.ts']!.tone).toBe('dim');
    expect(byId(selected.edges)['src/top.ts->src/left.ts']!.tone).toBe('highlight');
    expect(byId(selected.edges)['src/left.ts->src/bottom.ts']!.tone).toBe('dim');
    expect(selected.note).toBe('Detected static relationships, not runtime behavior.');
  });
});

describe('execution flow view', () => {
  it('puts each import step in its own column and labels cycle edges', () => {
    const d = buildFlowDiagram(FLOW, 'flow');
    const n = byId(d.nodes);
    expect(n['src/main.ts']!.x).toBeLessThan(n['src/top.ts']!.x);
    expect(n['src/left.ts']!.x).toBe(n['src/right.ts']!.x);
    expect(n['src/bottom.ts']!.badges).toContain('+2 not followed');
    expect(n['src/main.ts']!.tone).toBe('entry');
    const e = byId(d.edges);
    expect(e['src/right.ts->src/bottom.ts']!.tone).toBe('cross');
    expect(e['src/bottom.ts->src/main.ts']).toMatchObject({ tone: 'back', label: 'cycle' });
    expect(d.note).toMatch(/does not establish runtime order/);
  });
});

describe('module map view', () => {
  it('draws collapsed modules as nodes with import counts on edges', () => {
    const d = buildModuleDiagram(MODULES, new Set(), 'm');
    expect(d.nodes.map((n) => n.id)).toEqual(['src', 'test']);
    expect(d.edges).toEqual([
      expect.objectContaining({ source: 'test', target: 'src', label: '2' }),
    ]);
  });

  it('expands a module into a box holding its files, capped with a "+N more" entry', () => {
    const d = buildModuleDiagram(MODULES, new Set(['src']), 'm');
    const group = d.nodes.find((n) => n.id === 'src')!;
    const children = d.nodes.filter((n) => n.parentId === 'src');
    expect(group.tone).toBe('group');
    expect(children).toHaveLength(MODULE_FILES_SHOWN + 1);
    expect(children.at(-1)!.label).toBe('+6 more files');
    for (const c of children) {
      expect(c.x).toBeGreaterThanOrEqual(group.x);
      expect(c.y).toBeGreaterThanOrEqual(group.y);
      expect(c.x + c.width).toBeLessThanOrEqual(group.x + group.width);
      expect(c.y + c.height).toBeLessThanOrEqual(group.y + group.height);
    }
  });
});

describe('impact view', () => {
  it('groups affected files by distance (diamond and cycle fixture)', () => {
    expect(impactLayers(IMPACT)).toEqual([
      {
        distance: 1,
        files: [
          { path: 'src/left.ts', chain: ['src/left.ts', 'src/bottom.ts'] },
          { path: 'src/right.ts', chain: ['src/right.ts', 'src/bottom.ts'] },
        ],
      },
      {
        distance: 2,
        files: [{ path: 'src/top.ts', chain: ['src/top.ts', 'src/left.ts', 'src/bottom.ts'] }],
      },
      {
        distance: 3,
        files: [
          {
            path: 'src/main.ts',
            chain: ['src/main.ts', 'src/top.ts', 'src/left.ts', 'src/bottom.ts'],
          },
        ],
      },
    ]);
    expect(impactLayers({ affected: [] })).toEqual([]);
  });

  it('places the changed file rightmost and farther files further left', () => {
    const d = buildImpactDiagram(IMPACT, 'impact');
    const n = byId(d.nodes);
    expect(n['src/bottom.ts']).toMatchObject({ tone: 'target' });
    expect(n['src/main.ts']!.x).toBeLessThan(n['src/top.ts']!.x);
    expect(n['src/top.ts']!.x).toBeLessThan(n['src/left.ts']!.x);
    expect(n['src/left.ts']!.x).toBe(n['src/right.ts']!.x);
    expect(n['src/left.ts']!.x).toBeLessThan(n['src/bottom.ts']!.x);
    expect(d.edges.map((e) => e.id).sort()).toEqual([
      'src/left.ts->src/bottom.ts',
      'src/main.ts->src/top.ts',
      'src/right.ts->src/bottom.ts',
      'src/top.ts->src/left.ts',
    ]);
  });
});

describe('clustering large graphs', () => {
  it('groups files by the deepest folder level that stays under the cluster limit', () => {
    const c = clusterGraph(GRAPH, 3);
    expect(c.level).toBe(2);
    expect(c.clusters).toEqual([
      { id: 'src', files: 6, entries: 1, inCycles: 0 },
      { id: 'src/cycle', files: 3, entries: 0, inCycles: 3 },
      { id: 'src/types', files: 2, entries: 0, inCycles: 0 },
    ]);
    expect(c.edges).toEqual([]); // every import stays inside its folder here
    const top = clusterGraph(GRAPH, 1);
    expect(top.clusters).toEqual([{ id: 'src', files: 11, entries: 1, inCycles: 3 }]);
  });

  it('aggregates imports between folders and draws folders as nodes', () => {
    const graph = {
      nodes: [GRAPH.nodes[0]!, { ...GRAPH.nodes[1]!, id: 'lib/top.ts', path: 'lib/top.ts' }],
      edges: [
        { source: 'src/main.ts', target: 'lib/top.ts', importCount: 2, line: 1, typeOnly: false },
      ],
    };
    const c = clusterGraph(graph);
    expect(c.edges).toEqual([{ source: 'src', target: 'lib', count: 1 }]);
    const d = buildClusterDiagram(c, 'clusters');
    expect(d.nodes.map((n) => [n.id, n.sublabel, n.tone])).toEqual([
      ['lib', '1 file', 'default'],
      ['src', '1 file', 'entry'],
    ]);
    expect(d.edges[0]).toMatchObject({ label: '1' });
    expect(CLUSTER_THRESHOLD).toBe(400);
  });
});

describe('layer diagram', () => {
  it('stacks layers in the direction imports point, with counts on edges', () => {
    const d = buildLayerDiagram(LAYERED_ARCHITECTURE, 'layers');
    const y = (id: string) => d.nodes.find((n) => n.id === id)!.y;
    expect(d.direction).toBe('TB');
    expect(y('routes')).toBeLessThan(y('services'));
    expect(y('services')).toBeLessThan(y('models'));
    expect(d.edges.map((e) => [e.id, e.label])).toEqual([
      ['routes->services', '3'],
      ['services->models', '1'],
    ]);
    expect(d.nodes.find((n) => n.id === 'routes')).toMatchObject({
      label: 'Routes',
      sublabel: '2 files',
    });
  });

  it('highlights the selected layer and its neighbours and dims the rest', () => {
    const d = buildLayerDiagram(LAYERED_ARCHITECTURE, 'layers', 'routes');
    expect(Object.fromEntries(d.nodes.map((n) => [n.id, n.tone]))).toEqual({
      routes: 'focus',
      services: 'default',
      models: 'dim',
    });
    expect(d.edges.map((e) => e.tone)).toEqual(['highlight', 'dim']);
  });
});

describe('package diagram', () => {
  const all = new Set(['third_party', 'standard_library', 'unknown'] as const);

  it('puts code groups left and packages right, most imported first', () => {
    const d = buildPackageDiagram(DEPENDENCIES.usage, 'p', { classes: all, limit: 10 });
    const x = (id: string) => d.nodes.find((n) => n.id === id)!.x;
    expect(x(groupNodeId('src'))).toBeLessThan(x(packageNodeId('third_party', 'express')));
    expect(d.packagesShown).toBe(3);
    expect(d.edges.find((e) => e.id === 'code:src/routes->pkg:third_party:express')?.label).toBe(
      '2',
    );
  });

  it('keeps only the top packages, the kinds asked for and the name searched', () => {
    const top = buildPackageDiagram(DEPENDENCIES.usage, 'p', { classes: all, limit: 1 });
    expect(top.nodes.filter((n) => n.id.startsWith('pkg:')).map((n) => n.label)).toEqual([
      'express',
    ]);
    expect(top.packagesTotal).toBe(3);
    // A group with no visible package is left out.
    expect(top.nodes.some((n) => n.id === groupNodeId('src/services'))).toBe(false);

    const thirdParty = buildPackageDiagram(DEPENDENCIES.usage, 'p', {
      classes: new Set(['third_party']),
      limit: 10,
    });
    expect(thirdParty.nodes.some((n) => n.label === 'fs')).toBe(false);

    const found = buildPackageDiagram(DEPENDENCIES.usage, 'p', {
      classes: all,
      limit: 10,
      filter: 'LOD',
    });
    expect(found.nodes.filter((n) => n.id.startsWith('pkg:')).map((n) => n.label)).toEqual([
      'lodash',
    ]);
  });

  it('highlights what a selected package is connected to', () => {
    const d = buildPackageDiagram(DEPENDENCIES.usage, 'p', {
      classes: all,
      limit: 10,
      selected: packageNodeId('third_party', 'lodash'),
    });
    const tone = (id: string) => d.nodes.find((n) => n.id === id)!.tone;
    expect(tone(packageNodeId('third_party', 'lodash'))).toBe('focus');
    expect(tone(groupNodeId('src/services'))).toBe('default');
    expect(tone(groupNodeId('src/routes'))).toBe('dim');
    expect(d.edges.filter((e) => e.tone === 'highlight')).toHaveLength(1);
  });
});
