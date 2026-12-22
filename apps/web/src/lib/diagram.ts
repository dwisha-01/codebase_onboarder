import dagre from '@dagrejs/dagre';

/**
 * One renderer-independent model for every diagram: laid out once, then drawn by React Flow on
 * screen and by `toSvg` for export, so an export always contains the whole diagram (not just
 * the visible part) and uses colours that match the chosen theme.
 */
export type NodeTone =
  'default' | 'entry' | 'cycle' | 'focus' | 'related' | 'dim' | 'group' | 'target';
export type EdgeTone = 'default' | 'highlight' | 'dim' | 'back' | 'cross' | 'typeOnly';

export interface DiagramNode {
  id: string;
  label: string;
  sublabel?: string;
  /** Short markers shown on the node, e.g. "entry", "cycle 2". */
  badges?: string[];
  tone: NodeTone;
  /** Absolute top-left position and size, in diagram units. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Id of the group node this node is drawn inside (module map). */
  parentId?: string;
  /** Free data for the view (path, counts...). */
  data?: Record<string, unknown>;
}

export interface DiagramEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
  tone: EdgeTone;
  data?: Record<string, unknown>;
}

export interface Diagram {
  title: string;
  note: string;
  direction: 'LR' | 'TB';
  nodes: DiagramNode[];
  edges: DiagramEdge[];
}

export type UnplacedNode = Omit<DiagramNode, 'x' | 'y' | 'width' | 'height'> & {
  width?: number;
  height?: number;
};

const CHAR_WIDTH = 7;
export const NODE_HEIGHT = 46;

/** Node size from its text (monospace-ish estimate, clamped). */
export function nodeSize(label: string, sublabel?: string): { width: number; height: number } {
  const chars = Math.max(label.length, (sublabel ?? '').length * 0.85);
  return {
    width: Math.round(Math.min(300, Math.max(130, chars * CHAR_WIDTH + 28))),
    height: sublabel ? NODE_HEIGHT + 8 : NODE_HEIGHT,
  };
}

/** Last two path segments: "src/routes/users.ts" -> "routes/users.ts". */
export function shortPath(path: string): string {
  const parts = path.split('/');
  return parts.length <= 2 ? path : `…/${parts.slice(-2).join('/')}`;
}

/** Automatic layered layout (dagre) for graphs without a natural layer order. */
export function layoutWithDagre(
  nodes: UnplacedNode[],
  edges: DiagramEdge[],
  options: { direction?: 'LR' | 'TB'; rankSep?: number; nodeSep?: number } = {},
): DiagramNode[] {
  const g = new dagre.graphlib.Graph({ multigraph: false });
  g.setGraph({
    rankdir: options.direction ?? 'LR',
    ranksep: options.rankSep ?? 70,
    nodesep: options.nodeSep ?? 18,
    marginx: 0,
    marginy: 0,
  });
  g.setDefaultEdgeLabel(() => ({}));
  const sized = nodes.map((n) => {
    const size =
      n.width && n.height ? { width: n.width, height: n.height } : nodeSize(n.label, n.sublabel);
    g.setNode(n.id, size);
    return { ...n, ...size };
  });
  const ids = new Set(nodes.map((n) => n.id));
  for (const e of edges)
    if (ids.has(e.source) && ids.has(e.target) && e.source !== e.target)
      g.setEdge(e.source, e.target);
  dagre.layout(g);
  return sized.map((n) => {
    const p = g.node(n.id) as { x: number; y: number };
    return { ...n, x: Math.round(p.x - n.width / 2), y: Math.round(p.y - n.height / 2) };
  });
}

/**
 * Layout with fixed layers (execution flow depth, impact distance, ranks): layer i is column i.
 * Nodes are ordered within a layer by barycenter sweeps (the average position of their
 * neighbours in other layers), so edges cross less. Layers taller than `maxRows` wrap into
 * extra sub-columns, so a layer of 300 files stays readable. Runs in O((V + E) * sweeps).
 */
export function layoutInLayers(
  nodes: (UnplacedNode & { layer: number })[],
  edges: DiagramEdge[],
  options: { columnGap?: number; rowGap?: number; maxRows?: number; sweeps?: number } = {},
): DiagramNode[] {
  const columnGap = options.columnGap ?? 70;
  const rowGap = options.rowGap ?? 14;
  const maxRows = options.maxRows ?? 30;
  const sweeps = options.sweeps ?? 4;
  const layers = new Map<
    number,
    (UnplacedNode & { layer: number; width: number; height: number })[]
  >();
  const layerOf = new Map<string, number>();
  for (const n of nodes) {
    const size =
      n.width && n.height ? { width: n.width, height: n.height } : nodeSize(n.label, n.sublabel);
    const list = layers.get(n.layer) ?? [];
    list.push({ ...n, ...size });
    layers.set(n.layer, list);
    layerOf.set(n.id, n.layer);
  }
  const adjacent = new Map<string, string[]>();
  for (const e of edges) {
    if (!layerOf.has(e.source) || !layerOf.has(e.target) || e.source === e.target) continue;
    adjacent.set(e.source, [...(adjacent.get(e.source) ?? []), e.target]);
    adjacent.set(e.target, [...(adjacent.get(e.target) ?? []), e.source]);
  }
  const keys = [...layers.keys()].sort((a, b) => a - b);
  for (const key of keys)
    layers.get(key)!.sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
  // Position of each node within its layer, normalized to 0..1 so layers of different sizes compare.
  const position = new Map<string, number>();
  const record = (list: { id: string }[]) =>
    list.forEach((n, i) => position.set(n.id, list.length > 1 ? i / (list.length - 1) : 0.5));
  for (const key of keys) record(layers.get(key)!);
  for (let sweep = 0; sweep < sweeps; sweep++) {
    const order = sweep % 2 === 0 ? keys : [...keys].reverse();
    for (const key of order) {
      const list = layers.get(key)!;
      const score = new Map<string, number>();
      for (const n of list) {
        const others = (adjacent.get(n.id) ?? []).filter((o) => layerOf.get(o) !== key);
        score.set(
          n.id,
          others.length
            ? others.reduce((sum, o) => sum + position.get(o)!, 0) / others.length
            : position.get(n.id)!,
        );
      }
      list.sort((a, b) => score.get(a.id)! - score.get(b.id)! || a.label.localeCompare(b.label));
      record(list);
    }
  }

  const placed: DiagramNode[] = [];
  const columns: { list: (UnplacedNode & { layer: number; width: number; height: number })[] }[] =
    [];
  for (const key of keys) {
    const list = layers.get(key)!;
    for (let i = 0; i < list.length; i += maxRows)
      columns.push({ list: list.slice(i, i + maxRows) });
  }
  const columnHeight = (c: { list: { height: number }[] }) =>
    c.list.reduce((h, n) => h + n.height + rowGap, -rowGap);
  const tallest = Math.max(0, ...columns.map(columnHeight));
  let x = 0;
  for (const column of columns) {
    let y = Math.round((tallest - columnHeight(column)) / 2);
    const width = Math.max(...column.list.map((n) => n.width));
    for (const n of column.list) {
      const { layer: _layer, ...rest } = n;
      placed.push({ ...rest, x, y });
      y += n.height + rowGap;
    }
    x += width + columnGap;
  }
  return placed;
}

/** Strongly connected components (iterative Tarjan), so import cycles can share one rank. */
export function stronglyConnected(
  ids: string[],
  edges: { source: string; target: string }[],
): Map<string, number> {
  const out = new Map<string, string[]>();
  for (const e of edges) out.set(e.source, [...(out.get(e.source) ?? []), e.target]);
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const component = new Map<string, number>();
  let counter = 0;
  let components = 0;
  for (const start of ids) {
    if (index.has(start)) continue;
    const work: { id: string; next: number }[] = [{ id: start, next: 0 }];
    index.set(start, counter);
    low.set(start, counter++);
    stack.push(start);
    onStack.add(start);
    while (work.length > 0) {
      const frame = work[work.length - 1]!;
      const targets = out.get(frame.id) ?? [];
      if (frame.next < targets.length) {
        const t = targets[frame.next++]!;
        if (!index.has(t)) {
          index.set(t, counter);
          low.set(t, counter++);
          stack.push(t);
          onStack.add(t);
          work.push({ id: t, next: 0 });
        } else if (onStack.has(t)) {
          low.set(frame.id, Math.min(low.get(frame.id)!, index.get(t)!));
        }
        continue;
      }
      work.pop();
      const parent = work[work.length - 1];
      if (parent) low.set(parent.id, Math.min(low.get(parent.id)!, low.get(frame.id)!));
      if (low.get(frame.id) === index.get(frame.id)) {
        let member: string;
        do {
          member = stack.pop()!;
          onStack.delete(member);
          component.set(member, components);
        } while (member !== frame.id);
        components++;
      }
    }
  }
  return component;
}

/** Longest-path ranks (importers before what they import); files in one cycle share a rank. */
export function longestPathRanks(
  ids: string[],
  edges: { source: string; target: string }[],
): Map<string, number> {
  const known = new Set(ids);
  const inside = edges.filter((e) => known.has(e.source) && known.has(e.target));
  const component = stronglyConnected(ids, inside);
  const succ = new Map<number, Set<number>>();
  const indegree = new Map<number, number>();
  for (const c of new Set(component.values())) indegree.set(c, 0);
  for (const e of inside) {
    const a = component.get(e.source)!;
    const b = component.get(e.target)!;
    if (a === b) continue;
    const set = succ.get(a) ?? new Set<number>();
    if (!set.has(b)) {
      set.add(b);
      succ.set(a, set);
      indegree.set(b, indegree.get(b)! + 1);
    }
  }
  const rank = new Map<number, number>();
  const queue = [...indegree.entries()].filter(([, d]) => d === 0).map(([c]) => c);
  for (const c of queue) rank.set(c, 0);
  for (let i = 0; i < queue.length; i++) {
    const c = queue[i]!;
    for (const next of succ.get(c) ?? []) {
      rank.set(next, Math.max(rank.get(next) ?? 0, rank.get(c)! + 1));
      indegree.set(next, indegree.get(next)! - 1);
      if (indegree.get(next) === 0) queue.push(next);
    }
  }
  return new Map(ids.map((id) => [id, rank.get(component.get(id)!) ?? 0]));
}

/** Fast layered layout for large graphs (dagre is too slow above a few hundred nodes). */
export function layoutLayered(nodes: UnplacedNode[], edges: DiagramEdge[]): DiagramNode[] {
  const ranks = longestPathRanks(
    nodes.map((n) => n.id),
    edges,
  );
  return layoutInLayers(
    nodes.map((n) => ({ ...n, layer: ranks.get(n.id) ?? 0 })),
    edges,
  );
}

/** dagre for small graphs (nicer), the fast layered layout above this many nodes. */
export const DAGRE_MAX_NODES = 100;

export function autoLayout(nodes: UnplacedNode[], edges: DiagramEdge[]): DiagramNode[] {
  return nodes.length > DAGRE_MAX_NODES
    ? layoutLayered(nodes, edges)
    : layoutWithDagre(nodes, edges);
}

export function bounds(nodes: DiagramNode[]): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  if (nodes.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  const minX = Math.min(...nodes.map((n) => n.x));
  const minY = Math.min(...nodes.map((n) => n.y));
  const maxX = Math.max(...nodes.map((n) => n.x + n.width));
  const maxY = Math.max(...nodes.map((n) => n.y + n.height));
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

// --- Theme ------------------------------------------------------------------------------------

export interface DiagramPalette {
  background: string;
  text: string;
  muted: string;
  nodeFill: string;
  nodeStroke: string;
  groupFill: string;
  edge: string;
  tones: Record<NodeTone, { fill: string; stroke: string }>;
  edgeTones: Record<EdgeTone, string>;
}

export const PALETTES: Record<'light' | 'dark', DiagramPalette> = {
  light: {
    background: '#ffffff',
    text: '#0f172a',
    muted: '#64748b',
    nodeFill: '#ffffff',
    nodeStroke: '#cbd5e1',
    groupFill: '#f8fafc',
    edge: '#94a3b8',
    tones: {
      default: { fill: '#ffffff', stroke: '#cbd5e1' },
      entry: { fill: '#ecfdf5', stroke: '#059669' },
      cycle: { fill: '#fef2f2', stroke: '#dc2626' },
      focus: { fill: '#e0f2fe', stroke: '#0284c7' },
      related: { fill: '#f0f9ff', stroke: '#38bdf8' },
      dim: { fill: '#f8fafc', stroke: '#e2e8f0' },
      group: { fill: '#f8fafc', stroke: '#94a3b8' },
      target: { fill: '#fffbeb', stroke: '#d97706' },
    },
    edgeTones: {
      default: '#94a3b8',
      highlight: '#0284c7',
      dim: '#e2e8f0',
      back: '#dc2626',
      cross: '#a78bfa',
      typeOnly: '#cbd5e1',
    },
  },
  dark: {
    background: '#0a0a0a',
    text: '#f1f5f9',
    muted: '#94a3b8',
    nodeFill: '#171717',
    nodeStroke: '#404040',
    groupFill: '#111827',
    edge: '#64748b',
    tones: {
      default: { fill: '#171717', stroke: '#404040' },
      entry: { fill: '#052e1c', stroke: '#34d399' },
      cycle: { fill: '#3b0d0d', stroke: '#f87171' },
      focus: { fill: '#082f49', stroke: '#38bdf8' },
      related: { fill: '#0c1a26', stroke: '#0ea5e9' },
      dim: { fill: '#111111', stroke: '#262626' },
      group: { fill: '#111827', stroke: '#475569' },
      target: { fill: '#3a2504', stroke: '#fbbf24' },
    },
    edgeTones: {
      default: '#64748b',
      highlight: '#38bdf8',
      dim: '#262626',
      back: '#f87171',
      cross: '#a78bfa',
      typeOnly: '#404040',
    },
  },
};

// --- SVG export -------------------------------------------------------------------------------

export function escapeXml(text: string): string {
  return text.replace(
    /[<>&"']/g,
    (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]!,
  );
}

function fit(text: string, width: number, charWidth = CHAR_WIDTH): string {
  const max = Math.max(3, Math.floor((width - 16) / charWidth));
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Anchor points and a cubic curve between two nodes (side-to-side in the flow direction). */
export function edgePath(
  source: DiagramNode,
  target: DiagramNode,
  direction: 'LR' | 'TB',
): { d: string; mid: { x: number; y: number } } {
  let sx: number, sy: number, tx: number, ty: number;
  if (direction === 'LR') {
    const forward = target.x >= source.x + source.width / 2;
    sx = forward ? source.x + source.width : source.x;
    tx = forward ? target.x : target.x + target.width;
    sy = source.y + source.height / 2;
    ty = target.y + target.height / 2;
    const bend = Math.max(40, Math.abs(tx - sx) / 2) * (forward ? 1 : -1);
    return {
      d: `M${sx},${sy} C${sx + bend},${sy} ${tx - bend},${ty} ${tx},${ty}`,
      mid: { x: (sx + tx) / 2, y: (sy + ty) / 2 },
    };
  }
  const forward = target.y >= source.y + source.height / 2;
  sx = source.x + source.width / 2;
  tx = target.x + target.width / 2;
  sy = forward ? source.y + source.height : source.y;
  ty = forward ? target.y : target.y + target.height;
  const bend = Math.max(40, Math.abs(ty - sy) / 2) * (forward ? 1 : -1);
  return {
    d: `M${sx},${sy} C${sx},${sy + bend} ${tx},${ty - bend} ${tx},${ty}`,
    mid: { x: (sx + tx) / 2, y: (sy + ty) / 2 },
  };
}

const PADDING = 24;
const HEADER = 56;

/** The whole diagram as a standalone SVG document, in the given theme. */
export function toSvg(
  diagram: Diagram,
  theme: 'light' | 'dark',
): { svg: string; width: number; height: number } {
  const p = PALETTES[theme];
  const b = bounds(diagram.nodes);
  const width = Math.max(480, Math.ceil(b.width + PADDING * 2));
  const height = Math.ceil(b.height + PADDING * 2 + HEADER);
  const ox = PADDING - b.x;
  const oy = PADDING + HEADER - b.y;
  const byId = new Map(diagram.nodes.map((n) => [n.id, n]));
  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif">`,
    `<title>${escapeXml(diagram.title)}</title>`,
    `<defs>${(Object.entries(p.edgeTones) as [EdgeTone, string][])
      .map(
        ([tone, color]) =>
          `<marker id="arrow-${tone}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${color}"/></marker>`,
      )
      .join('')}</defs>`,
    `<rect width="100%" height="100%" fill="${p.background}"/>`,
    `<text x="${PADDING}" y="26" font-size="15" font-weight="600" fill="${p.text}">${escapeXml(fit(diagram.title, width - PADDING * 2, 8))}</text>`,
    `<text x="${PADDING}" y="45" font-size="11" fill="${p.muted}">${escapeXml(fit(diagram.note, width - PADDING * 2, 6))}</text>`,
    `<g transform="translate(${ox},${oy})">`,
  );
  // Groups first (behind), then edges, then nodes on top.
  const groups = diagram.nodes.filter((n) => n.tone === 'group');
  const others = diagram.nodes.filter((n) => n.tone !== 'group');
  for (const n of groups) {
    out.push(
      `<g><rect x="${n.x}" y="${n.y}" width="${n.width}" height="${n.height}" rx="10" fill="${p.tones.group.fill}" stroke="${p.tones.group.stroke}" stroke-dasharray="4 3"/>`,
      `<text x="${n.x + 12}" y="${n.y + 20}" font-size="12" font-weight="600" fill="${p.text}">${escapeXml(fit(n.label, n.width))}</text>`,
      n.sublabel
        ? `<text x="${n.x + 12}" y="${n.y + 36}" font-size="10" fill="${p.muted}">${escapeXml(fit(n.sublabel, n.width, 6))}</text>`
        : '',
      '</g>',
    );
  }
  for (const e of diagram.edges) {
    const s = byId.get(e.source);
    const t = byId.get(e.target);
    if (!s || !t) continue;
    const { d, mid } = edgePath(s, t, diagram.direction);
    const color = p.edgeTones[e.tone];
    const dash =
      e.tone === 'cross' || e.tone === 'back' || e.tone === 'typeOnly'
        ? ' stroke-dasharray="5 4"'
        : '';
    out.push(
      `<path d="${d}" fill="none" stroke="${color}" stroke-width="${e.tone === 'highlight' ? 2 : 1.3}"${dash} marker-end="url(#arrow-${e.tone})"/>`,
    );
    if (e.label) {
      const w = e.label.length * 6.5 + 10;
      out.push(
        `<rect x="${mid.x - w / 2}" y="${mid.y - 9}" width="${w}" height="18" rx="9" fill="${p.background}" stroke="${color}"/>`,
        `<text x="${mid.x}" y="${mid.y + 4}" font-size="10" text-anchor="middle" fill="${p.text}">${escapeXml(e.label)}</text>`,
      );
    }
  }
  for (const n of others) {
    const tone = p.tones[n.tone];
    const badges = n.badges?.length ? ` · ${n.badges.join(' · ')}` : '';
    out.push(
      `<g><rect x="${n.x}" y="${n.y}" width="${n.width}" height="${n.height}" rx="8" fill="${tone.fill}" stroke="${tone.stroke}" stroke-width="${n.tone === 'default' || n.tone === 'dim' ? 1 : 2}"/>`,
      `<text x="${n.x + 10}" y="${n.y + (n.sublabel ? 20 : n.height / 2 + 4)}" font-size="12" font-weight="500" fill="${n.tone === 'dim' ? p.muted : p.text}">${escapeXml(fit(n.label, n.width))}</text>`,
      n.sublabel || badges
        ? `<text x="${n.x + 10}" y="${n.y + 38}" font-size="10" fill="${p.muted}">${escapeXml(fit(`${n.sublabel ?? ''}${badges}`.replace(/^ · /, ''), n.width, 6))}</text>`
        : '',
      '</g>',
    );
  }
  out.push('</g></svg>');
  return { svg: out.filter(Boolean).join('\n'), width, height };
}

/** Rasterizes the SVG at `scale` (2x by default) to a PNG blob. Browser only. */
export async function svgToPng(
  svg: string,
  width: number,
  height: number,
  scale = 2,
): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = new Image();
    image.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('The diagram could not be rendered as an image.'));
      image.src = url;
    });
    const canvas = document.createElement('canvas');
    // Browsers cap canvas size (about 16k px per side); shrink the scale for huge diagrams.
    const safeScale = Math.min(scale, 16_000 / width, 16_000 / height);
    canvas.width = Math.round(width * safeScale);
    canvas.height = Math.round(height * safeScale);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This browser cannot export PNG images.');
    context.scale(safeScale, safeScale);
    context.drawImage(image, 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('PNG export failed.'))),
        'image/png',
      ),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

// --- JSON export --------------------------------------------------------------------------------

export const EXPORT_FORMAT = 'codebase-onboarder/diagram';

export interface DiagramExport {
  format: typeof EXPORT_FORMAT;
  version: 1;
  diagram: 'dependency-graph' | 'execution-flow' | 'module-map' | 'impact' | 'symbol-impact';
  analysisId: string;
  repository: string | null;
  exportedAt: string;
  note: string;
  /** Filters and settings that produced this view. */
  settings: Record<string, unknown>;
  /** The data shown: API records for the visible nodes and edges. */
  nodes: unknown[];
  edges: unknown[];
}

export function diagramExport(
  input: Omit<DiagramExport, 'format' | 'version' | 'exportedAt'>,
  now = new Date(),
): DiagramExport {
  return { format: EXPORT_FORMAT, version: 1, exportedAt: now.toISOString(), ...input };
}

export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportFilename(
  repository: string | null,
  diagram: string,
  extension: string,
): string {
  const base = `${repository ?? 'repository'}-${diagram}`.replace(/[^A-Za-z0-9._-]+/g, '-');
  return `${base}.${extension}`;
}

/** Identity of a layout: node ids and positions. */
export function layoutKey(diagram: Diagram): string {
  let hash = 0;
  for (const n of diagram.nodes) {
    const part = `${n.id}:${n.x}:${n.y}:${n.width}:${n.height};`;
    for (let i = 0; i < part.length; i++) hash = (Math.imul(31, hash) + part.charCodeAt(i)) | 0;
  }
  return `${diagram.nodes.length}:${hash}`;
}
