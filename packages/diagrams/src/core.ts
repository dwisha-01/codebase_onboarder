import dagre from '@dagrejs/dagre';

/**
 * One renderer-independent model for every diagram: laid out once, then drawn by each app (React
 * Flow and an SVG export on the web, react-native-svg on the phone), so both show the same picture.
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
  /** Source language, drawn as a colored edge plus its name (never color alone). */
  language?: string | null;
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
export { CHAR_WIDTH };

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

// --- Edges ---------------------------------------------------------------------------------------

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

// --- Layout identity -----------------------------------------------------------------------------

/** Identity of a layout: node ids and positions. */
export function layoutKey(diagram: Diagram): string {
  let hash = 0;
  for (const n of diagram.nodes) {
    const part = `${n.id}:${n.x}:${n.y}:${n.width}:${n.height};`;
    for (let i = 0; i < part.length; i++) hash = (Math.imul(31, hash) + part.charCodeAt(i)) | 0;
  }
  return `${diagram.nodes.length}:${hash}`;
}

// --- Label zoom ---------------------------------------------------------------------------------

/** Below this zoom, labels are drawn larger than the node so they stay readable. */
const FAR_ZOOM = 0.5;
/** Below this zoom, only key nodes (entry, focus, cycle, selected) keep their labels. */
const TINY_ZOOM = 0.15;
/** Labels aim for this on-screen size relative to their normal size at zoom 1. */
const LABEL_TARGET = 0.75;

/** Zoom bucket and label scale for a zoom level (exported for tests). */
export function labelZoom(zoom: number): { bucket: 'near' | 'far' | 'tiny'; scale: number } {
  if (zoom >= FAR_ZOOM) return { bucket: 'near', scale: 1 };
  return {
    bucket: zoom < TINY_ZOOM ? 'tiny' : 'far',
    scale: Math.min(LABEL_TARGET / zoom, 6),
  };
}
