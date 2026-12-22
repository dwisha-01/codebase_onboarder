import { describe, expect, it } from 'vitest';
import {
  bounds,
  diagramExport,
  EXPORT_FORMAT,
  exportFilename,
  labelZoom,
  layoutInLayers,
  layoutWithDagre,
  nodeSize,
  PALETTES,
  shortPath,
  toSvg,
  type Diagram,
  type DiagramEdge,
} from './diagram';

const edge = (source: string, target: string): DiagramEdge => ({
  id: `${source}->${target}`,
  source,
  target,
  tone: 'default',
});

const overlaps = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

describe('layout', () => {
  it('sizes nodes from their text within limits', () => {
    expect(nodeSize('a.ts')).toEqual({ width: 130, height: 46 });
    expect(nodeSize('x'.repeat(200)).width).toBe(300);
    expect(nodeSize('a.ts', 'src').height).toBe(54);
    expect(shortPath('src/routes/users.ts')).toBe('…/routes/users.ts');
    expect(shortPath('a/b.ts')).toBe('a/b.ts');
  });

  it('dagre places importers left of what they import, without overlaps', () => {
    const nodes = ['a', 'b', 'c', 'd'].map((id) => ({
      id,
      label: `${id}.ts`,
      tone: 'default' as const,
    }));
    const placed = layoutWithDagre(nodes, [
      edge('a', 'b'),
      edge('a', 'c'),
      edge('b', 'd'),
      edge('c', 'd'),
    ]);
    const at = Object.fromEntries(placed.map((n) => [n.id, n]));
    expect(at.a!.x).toBeLessThan(at.b!.x);
    expect(at.b!.x).toBeLessThan(at.d!.x);
    for (let i = 0; i < placed.length; i++)
      for (let j = i + 1; j < placed.length; j++)
        expect(overlaps(placed[i]!, placed[j]!)).toBe(false);
  });

  it('fixed layers become columns, ordered by their parents', () => {
    const nodes = [
      { id: 'root', label: 'root', tone: 'default' as const, layer: 0 },
      { id: 'b', label: 'b', tone: 'default' as const, layer: 1 },
      { id: 'a', label: 'a', tone: 'default' as const, layer: 1 },
      { id: 'b-child', label: 'zz', tone: 'default' as const, layer: 2 },
      { id: 'a-child', label: 'yy', tone: 'default' as const, layer: 2 },
    ];
    const placed = layoutInLayers(nodes, [
      edge('root', 'a'),
      edge('root', 'b'),
      edge('a', 'a-child'),
      edge('b', 'b-child'),
    ]);
    const at = Object.fromEntries(placed.map((n) => [n.id, n]));
    expect(at.root!.x).toBe(0);
    expect(at.a!.x).toBe(at.b!.x);
    expect(at['a-child']!.x).toBeGreaterThan(at.a!.x);
    expect(at.a!.y).toBeLessThan(at.b!.y); // same parent: alphabetical
    expect(at['a-child']!.y).toBeLessThan(at['b-child']!.y); // follows its parent, not its own label
    expect(bounds(placed).x).toBe(0);
  });
});

describe('toSvg', () => {
  const diagram: Diagram = {
    title: 'acme/app: dependency graph',
    note: 'Detected static relationships, not runtime behavior.',
    direction: 'LR',
    nodes: [
      {
        id: 'a',
        label: '<a & b>.ts',
        sublabel: 'src',
        tone: 'entry',
        x: 0,
        y: 0,
        width: 160,
        height: 54,
      },
      { id: 'b', label: 'b.ts', tone: 'default', x: 400, y: 900, width: 130, height: 46 },
    ],
    edges: [{ id: 'a->b', source: 'a', target: 'b', tone: 'back', label: 'cycle' }],
  };

  it('contains every node, escaped, and spans the whole diagram (not just a viewport)', () => {
    const { svg, width, height } = toSvg(diagram, 'light');
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg).toContain('&lt;a &amp; b&gt;.ts');
    expect(svg).not.toContain('<a & b>');
    expect(svg).toContain('b.ts');
    expect(svg).toContain('Detected static relationships, not runtime behavior.');
    expect(width).toBeGreaterThanOrEqual(530);
    expect(height).toBeGreaterThanOrEqual(946 + 56);
    expect(svg).toContain(`viewBox="0 0 ${width} ${height}"`);
    expect(svg.match(/<path d="M[-\d.]+,[-\d.]+ C/g)).toHaveLength(1);
    expect(svg).toContain('marker-end="url(#arrow-back)"');
    expect(svg).toContain('stroke-dasharray="5 4"');
  });

  it('uses the theme colours, so dark exports stay dark', () => {
    expect(toSvg(diagram, 'dark').svg).toContain(`fill="${PALETTES.dark.background}"`);
    expect(toSvg(diagram, 'dark').svg).toContain(PALETTES.dark.tones.entry.stroke);
    expect(toSvg(diagram, 'light').svg).toContain(`fill="${PALETTES.light.background}"`);
  });
});

describe('JSON export', () => {
  it('has a stable, versioned shape', () => {
    const exported = diagramExport(
      {
        diagram: 'impact',
        analysisId: 'id-1',
        repository: 'acme/app',
        note: 'note',
        settings: { path: 'src/a.ts', maxDepth: 3 },
        nodes: [{ path: 'src/a.ts' }],
        edges: [],
      },
      new Date('2026-01-02T03:04:05Z'),
    );
    expect(exported).toEqual({
      format: EXPORT_FORMAT,
      version: 1,
      exportedAt: '2026-01-02T03:04:05.000Z',
      diagram: 'impact',
      analysisId: 'id-1',
      repository: 'acme/app',
      note: 'note',
      settings: { path: 'src/a.ts', maxDepth: 3 },
      nodes: [{ path: 'src/a.ts' }],
      edges: [],
    });
    expect(JSON.parse(JSON.stringify(exported))).toEqual(exported);
    expect(exportFilename('acme/my app', 'module-map', 'png')).toBe('acme-my-app-module-map.png');
  });
});

describe('labelZoom', () => {
  it('keeps labels normal near, counter-scales them far out, and caps the scale', () => {
    expect(labelZoom(1)).toEqual({ bucket: 'near', scale: 1 });
    expect(labelZoom(0.6)).toEqual({ bucket: 'near', scale: 1 });
    expect(labelZoom(0.375)).toEqual({ bucket: 'far', scale: 2 });
    expect(labelZoom(0.1)).toEqual({ bucket: 'tiny', scale: 6 });
  });
});
