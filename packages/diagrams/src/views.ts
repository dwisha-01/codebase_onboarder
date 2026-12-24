import {
  EXECUTION_FLOW_NOTE,
  STATIC_RELATIONSHIPS_NOTE,
  type ArchitectureResponse,
  type DependenciesResponse,
  type FlowResponse,
  type GraphResponse,
  type ImpactResponse,
  type ModulesResponse,
  STATIC_REFERENCES_NOTE,
  type SymbolDependent,
  type SymbolImpactResponse,
} from '@onboarder/shared';
import {
  autoLayout,
  layoutInLayers,
  layoutWithDagre,
  nodeSize,
  type Diagram,
  type DiagramEdge,
  type DiagramNode,
  type NodeTone,
  type UnplacedNode,
} from './core.js';
import { formatNumber, plural } from './format.js';

const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1);
const dirName = (path: string) =>
  path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '(root)';

// --- Dependency graph -----------------------------------------------------------------------------

/** Files the given file imports (dependencies) and files that import it (dependents). */
export function neighbours(edges: { source: string; target: string }[], id: string) {
  const dependencies = new Set<string>();
  const dependents = new Set<string>();
  for (const e of edges) {
    if (e.source === id && e.target !== id) dependencies.add(e.target);
    if (e.target === id && e.source !== id) dependents.add(e.source);
  }
  return { dependencies: [...dependencies].sort(), dependents: [...dependents].sort() };
}

/** Removes files with no import in either direction among the shown ones (keeps `keep`). */
export function withoutIsolated<T extends Pick<GraphResponse, 'nodes' | 'edges'>>(
  graph: T,
  keep?: string | null,
): { graph: T; hidden: number } {
  const connected = new Set<string>();
  for (const e of graph.edges) {
    connected.add(e.source);
    connected.add(e.target);
  }
  const nodes = graph.nodes.filter((n) => connected.has(n.id) || n.id === keep);
  return { graph: { ...graph, nodes }, hidden: graph.nodes.length - nodes.length };
}

/** "Showing N of M" when the server capped the graph; null when everything matching is shown. */
export function truncationText(
  graph: Pick<GraphResponse, 'nodes' | 'edges' | 'matched' | 'truncated'>,
): string | null {
  if (!graph.truncated) return null;
  const edges =
    graph.edges.length < graph.matched.edges
      ? ` and ${formatNumber(graph.edges.length)} of ${formatNumber(graph.matched.edges)} imports`
      : '';
  return `Showing ${formatNumber(graph.nodes.length)} of ${formatNumber(graph.matched.nodes)} matching files${edges}, the most connected first. Refine the filters or focus on a file to see the rest.`;
}

export function buildGraphDiagram(
  graph: GraphResponse,
  options: { focus?: string | null; selected?: string | null; title: string },
): Diagram {
  const selected =
    options.selected && graph.nodes.some((n) => n.id === options.selected)
      ? options.selected
      : null;
  const near = selected ? neighbours(graph.edges, selected) : null;
  const related = new Set(near ? [...near.dependencies, ...near.dependents] : []);
  const cycleOf = new Map(graph.nodes.map((n) => [n.id, n.cycleId]));

  const nodes = graph.nodes.map((n) => {
    let tone: NodeTone = n.isEntry ? 'entry' : n.cycleId !== null ? 'cycle' : 'default';
    if (n.id === options.focus) tone = 'focus';
    if (selected) tone = n.id === selected ? 'focus' : related.has(n.id) ? 'related' : 'dim';
    const badges = [
      ...(n.isEntry ? ['entry'] : []),
      ...(n.cycleId !== null ? [`cycle ${n.cycleId}`] : []),
      `in ${n.fanIn} · out ${n.fanOut}`,
    ];
    return {
      id: n.id,
      label: baseName(n.path),
      sublabel: dirName(n.path),
      badges,
      tone,
      language: n.language,
      data: { path: n.path },
    };
  });
  const edges: DiagramEdge[] = graph.edges.map((e) => {
    const inCycle =
      !e.typeOnly &&
      cycleOf.get(e.source) !== null &&
      cycleOf.get(e.source) === cycleOf.get(e.target);
    let tone: DiagramEdge['tone'] = e.typeOnly ? 'typeOnly' : inCycle ? 'back' : 'default';
    if (selected) tone = e.source === selected || e.target === selected ? 'highlight' : 'dim';
    return {
      id: `${e.source}->${e.target}`,
      source: e.source,
      target: e.target,
      tone,
      data: { line: e.line, importCount: e.importCount },
    };
  });
  return {
    title: options.title,
    note: STATIC_RELATIONSHIPS_NOTE,
    direction: 'LR',
    nodes: autoLayout(nodes, edges),
    edges,
  };
}

// --- Execution flow -------------------------------------------------------------------------------

export function buildFlowDiagram(flow: FlowResponse, title: string): Diagram {
  const nodes = flow.nodes.map((n) => ({
    id: n.path,
    label: baseName(n.path),
    sublabel: dirName(n.path),
    layer: n.depth,
    tone: (n.depth === 0 ? 'entry' : 'default') as NodeTone,
    badges: [
      ...(n.depth === 0 ? ['start'] : [`step ${n.depth}`]),
      ...(n.unexplored ? [`+${n.unexplored} not followed`] : []),
    ],
    data: { path: n.path },
  }));
  const edges: DiagramEdge[] = flow.edges.map((e) => ({
    id: `${e.source}->${e.target}`,
    source: e.source,
    target: e.target,
    tone: e.kind === 'back' ? 'back' : e.kind === 'cross' ? 'cross' : 'default',
    label: e.kind === 'back' ? 'cycle' : undefined,
    data: { line: e.line, kind: e.kind },
  }));
  return {
    title,
    note: EXECUTION_FLOW_NOTE,
    direction: 'LR',
    nodes: layoutInLayers(
      nodes,
      edges.filter((e) => e.tone === 'default'),
    ),
    edges,
  };
}

// --- Module map -----------------------------------------------------------------------------------

export const MODULE_FILES_SHOWN = 24;
const FILE_W = 190;
const FILE_H = 34;
const GAP = 8;
const GROUP_PAD = 12;
const GROUP_HEADER = 46;

/** Columns used to lay out an expanded module's files. */
export function moduleColumns(fileCount: number): number {
  return Math.max(
    1,
    Math.min(3, Math.ceil(Math.sqrt(Math.min(fileCount, MODULE_FILES_SHOWN) / 2))),
  );
}

export function buildModuleDiagram(
  modules: ModulesResponse,
  expanded: ReadonlySet<string>,
  title: string,
): Diagram {
  const groupNodes = modules.groups.map((g) => {
    const sublabel = `${plural(g.fileCount, 'file')}${g.languages.length ? ` · ${g.languages.slice(0, 3).join(', ')}` : ''}`;
    if (!expanded.has(g.id)) {
      const size = nodeSize(g.id, sublabel);
      return {
        id: g.id,
        label: g.id,
        sublabel,
        tone: 'default' as NodeTone,
        badges: g.internalEdges ? [`${g.internalEdges} internal imports`] : [],
        width: size.width,
        height: size.height,
        data: { module: g.id, expanded: false },
      };
    }
    const shown = Math.min(g.files.length, MODULE_FILES_SHOWN);
    const cols = moduleColumns(g.files.length);
    const rows = Math.ceil(shown / cols) + (g.fileCount > shown ? 1 : 0);
    return {
      id: g.id,
      label: g.id,
      sublabel,
      tone: 'group' as NodeTone,
      width: GROUP_PAD * 2 + cols * FILE_W + (cols - 1) * GAP,
      height: GROUP_HEADER + rows * (FILE_H + GAP) + GROUP_PAD - GAP,
      data: { module: g.id, expanded: true },
    };
  });
  const edges: DiagramEdge[] = modules.edges.map((e) => ({
    id: `${e.source}->${e.target}`,
    source: e.source,
    target: e.target,
    label: formatNumber(e.count),
    tone: 'default',
    data: { count: e.count },
  }));
  const placed = layoutWithDagre(groupNodes, edges, { rankSep: 90, nodeSep: 24 });
  const children: DiagramNode[] = [];
  for (const group of placed) {
    if (!expanded.has(group.id)) continue;
    const g = modules.groups.find((m) => m.id === group.id)!;
    const cols = moduleColumns(g.files.length);
    g.files.slice(0, MODULE_FILES_SHOWN).forEach((file, i) => {
      children.push({
        id: `${group.id}::${file.path}`,
        label: baseName(file.path),
        tone: 'default',
        x: group.x + GROUP_PAD + (i % cols) * (FILE_W + GAP),
        y: group.y + GROUP_HEADER + Math.floor(i / cols) * (FILE_H + GAP),
        width: FILE_W,
        height: FILE_H,
        parentId: group.id,
        data: { path: file.path },
      });
    });
    if (g.fileCount > MODULE_FILES_SHOWN) {
      const i = MODULE_FILES_SHOWN;
      children.push({
        id: `${group.id}::more`,
        label: `+${plural(g.fileCount - MODULE_FILES_SHOWN, 'more file', 'more files')}`,
        tone: 'dim',
        x: group.x + GROUP_PAD,
        y: group.y + GROUP_HEADER + Math.ceil(i / cols) * (FILE_H + GAP),
        width: FILE_W,
        height: FILE_H,
        parentId: group.id,
      });
    }
  }
  return {
    title,
    note: STATIC_RELATIONSHIPS_NOTE,
    direction: 'LR',
    nodes: [...placed, ...children],
    edges,
  };
}

// --- Impact ---------------------------------------------------------------------------------------

export interface ImpactLayer {
  distance: number;
  files: { path: string; chain: string[] }[];
}

/** Affected files grouped by import distance from the target, nearest first. */
export function impactLayers(impact: Pick<ImpactResponse, 'affected'>): ImpactLayer[] {
  const layers = new Map<number, ImpactLayer['files']>();
  for (const file of impact.affected) {
    const list = layers.get(file.distance) ?? [];
    list.push({ path: file.path, chain: file.chain });
    layers.set(file.distance, list);
  }
  return [...layers.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([distance, files]) => ({
      distance,
      files: files.sort((a, b) => a.path.localeCompare(b.path)),
    }));
}

/** Target on the right; files that import it (directly or through others) to the left by distance. */
export function buildImpactDiagram(impact: ImpactResponse, title: string): Diagram {
  const maxDistance = Math.max(0, ...impact.affected.map((a) => a.distance));
  const nodes = [
    {
      id: impact.target,
      label: baseName(impact.target),
      sublabel: dirName(impact.target),
      tone: 'target' as NodeTone,
      layer: maxDistance,
      badges: ['changed file'],
      data: { path: impact.target },
    },
    ...impact.affected.map((a) => ({
      id: a.path,
      label: baseName(a.path),
      sublabel: dirName(a.path),
      tone: 'default' as NodeTone,
      layer: maxDistance - a.distance,
      badges: [`distance ${a.distance}`],
      data: { path: a.path },
    })),
  ];
  const edgeIds = new Set<string>();
  const edges: DiagramEdge[] = [];
  for (const a of impact.affected) {
    // chain = [affected, ..., target]: the first step is the import that makes this file affected.
    const [from, to] = a.chain;
    if (!from || !to) continue;
    const id = `${from}->${to}`;
    if (edgeIds.has(id)) continue;
    edgeIds.add(id);
    edges.push({ id, source: from, target: to, tone: 'default' });
  }
  return {
    title,
    note: STATIC_RELATIONSHIPS_NOTE,
    direction: 'LR',
    nodes: layoutInLayers(nodes, edges),
    edges,
  };
}

/** Folders that contain source files, up to three levels deep, for the directory filter. */
export function directoryOptions(paths: readonly string[]): string[] {
  const dirs = new Set<string>();
  for (const p of paths) {
    const parts = p.split('/').slice(0, -1);
    for (let i = 1; i <= Math.min(3, parts.length); i++) dirs.add(parts.slice(0, i).join('/'));
  }
  return [...dirs].sort();
}

// --- Clustering large graphs ----------------------------------------------------------------------

/** Above this many files the dependency graph is drawn as folders (clusters) by default. */
export const CLUSTER_THRESHOLD = 400;
const MAX_CLUSTERS = 60;

const folderAt = (path: string, level: number) => {
  const dirs = path.split('/').slice(0, -1);
  return dirs.length === 0 ? '(root)' : dirs.slice(0, level).join('/');
};

export interface GraphCluster {
  id: string;
  files: number;
  entries: number;
  inCycles: number;
}

/**
 * Groups graph files by folder, at the deepest folder level that still gives at most
 * MAX_CLUSTERS groups, and aggregates imports between folders (with counts).
 */
export function clusterGraph(
  graph: Pick<GraphResponse, 'nodes' | 'edges'>,
  maxClusters = MAX_CLUSTERS,
) {
  let level = 1;
  let best = 0;
  for (let l = 1; l <= 6; l++) {
    const count = new Set(graph.nodes.map((n) => folderAt(n.path, l))).size;
    if (count > maxClusters) break;
    if (count > best) {
      best = count;
      level = l;
    }
  }
  const clusterOf = new Map(graph.nodes.map((n) => [n.id, folderAt(n.path, level)]));
  const clusters = new Map<string, GraphCluster>();
  for (const n of graph.nodes) {
    const id = clusterOf.get(n.id)!;
    const c = clusters.get(id) ?? { id, files: 0, entries: 0, inCycles: 0 };
    c.files++;
    if (n.isEntry) c.entries++;
    if (n.cycleId !== null) c.inCycles++;
    clusters.set(id, c);
  }
  const edges = new Map<string, { source: string; target: string; count: number }>();
  for (const e of graph.edges) {
    const a = clusterOf.get(e.source);
    const b = clusterOf.get(e.target);
    if (!a || !b || a === b) continue;
    const key = `${a}->${b}`;
    const edge = edges.get(key) ?? { source: a, target: b, count: 0 };
    edge.count++;
    edges.set(key, edge);
  }
  return {
    level,
    clusters: [...clusters.values()].sort((x, y) => x.id.localeCompare(y.id)),
    edges: [...edges.values()].sort(
      (x, y) => y.count - x.count || x.source.localeCompare(y.source),
    ),
  };
}

export function buildClusterDiagram(
  clustered: ReturnType<typeof clusterGraph>,
  title: string,
): Diagram {
  const nodes = clustered.clusters.map((c) => ({
    id: c.id,
    label: c.id,
    sublabel: plural(c.files, 'file'),
    badges: [
      ...(c.entries ? [`${c.entries} entry`] : []),
      ...(c.inCycles ? [`${c.inCycles} in cycles`] : []),
    ],
    tone: (c.entries ? 'entry' : c.inCycles ? 'cycle' : 'default') as NodeTone,
    data: { cluster: c.id },
  }));
  const edges: DiagramEdge[] = clustered.edges.map((e) => ({
    id: `${e.source}->${e.target}`,
    source: e.source,
    target: e.target,
    label: formatNumber(e.count),
    tone: 'default',
  }));
  return {
    title,
    note: STATIC_RELATIONSHIPS_NOTE,
    direction: 'LR',
    nodes: autoLayout(nodes, edges),
    edges,
  };
}

export interface SymbolImpactLayer {
  distance: number;
  dependents: SymbolDependent[];
}

/** Dependents grouped by distance (1 = uses the symbol directly). */
export function symbolImpactLayers(
  impact: Pick<SymbolImpactResponse, 'dependents'>,
): SymbolImpactLayer[] {
  const layers = new Map<number, SymbolDependent[]>();
  for (const d of impact.dependents) {
    const list = layers.get(d.distance) ?? [];
    list.push(d);
    layers.set(d.distance, list);
  }
  return [...layers.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([distance, dependents]) => ({ distance, dependents }));
}

/** "foo", "UserService.find", or "top level" for a use outside any symbol. */
export function symbolLabel(symbol: string | null): string {
  return symbol ?? 'top level';
}

/**
 * The selected symbol as the anchor column; its dependents to the left by distance (arrows point
 * to what they use) and the files that re-export it to the right. A use between two dependents at
 * the same distance is a cross edge; a use pointing to a farther layer closes a cycle.
 */
export function buildSymbolImpactDiagram(impact: SymbolImpactResponse, title: string): Diagram {
  const maxDistance = Math.max(0, ...impact.dependents.map((d) => d.distance));
  const targetId = `${impact.target.path}#${impact.target.symbol}`;
  const endpointPaths = new Set(
    (impact.safety?.endpoints ?? []).filter((e) => !e.direct).map((e) => e.path),
  );
  const distanceOf = new Map<string, number>([[targetId, 0]]);
  for (const d of impact.dependents) distanceOf.set(d.id, d.distance);

  const nodes: (UnplacedNode & { layer: number })[] = [
    {
      id: targetId,
      label: impact.target.symbol,
      sublabel: impact.target.path,
      tone: 'target',
      layer: maxDistance,
      badges: (impact.safety?.endpoints ?? []).some((e) => e.direct) ? ['endpoint handler'] : [],
      data: { path: impact.target.path, line: impact.target.startLine },
    },
    ...impact.dependents.map((d) => ({
      id: d.id,
      label: symbolLabel(d.symbol),
      sublabel: d.path,
      tone: (d.isEntryFile ? 'entry' : 'default') as NodeTone,
      layer: maxDistance - d.distance,
      badges: [
        ...(d.role === 'test' ? ['test'] : []),
        ...(d.isEntryFile ? ['entry file'] : []),
        ...(endpointPaths.has(d.path) ? ['routes'] : []),
      ],
      data: { path: d.path, line: d.via.line },
    })),
    ...impact.reexportedBy.map((r) => ({
      id: `reexport:${r.path}`,
      label: baseName(r.path),
      sublabel: dirName(r.path),
      tone: 'related' as NodeTone,
      layer: maxDistance + 1,
      badges: ['re-exports'],
      data: { path: r.path, line: r.line },
    })),
  ];
  const ids = new Set(nodes.map((n) => n.id));
  const edges: DiagramEdge[] = [];
  for (const e of impact.edges) {
    if (!ids.has(e.source) || !ids.has(e.target)) continue;
    // Uses point to closer layers; same layer = between two dependents; farther = closes a cycle.
    const from = distanceOf.get(e.source) ?? 0;
    const to = distanceOf.get(e.target) ?? 0;
    edges.push({
      id: `${e.source}->${e.target}`,
      source: e.source,
      target: e.target,
      tone: from > to ? 'default' : from === to ? 'cross' : 'back',
      data: { line: e.line },
    });
  }
  for (const r of impact.reexportedBy)
    edges.push({
      id: `reexport:${r.path}->${targetId}`,
      source: `reexport:${r.path}`,
      target: targetId,
      tone: 'typeOnly',
    });
  return {
    title,
    note: STATIC_REFERENCES_NOTE,
    direction: 'LR',
    nodes: layoutInLayers(nodes, edges),
    edges,
  };
}

// --- Architecture layers --------------------------------------------------------------------------

export const LAYER_LABEL: Record<string, string> = {
  routes: 'Routes',
  controllers: 'Controllers / handlers',
  services: 'Services',
  models: 'Models / data',
  ui: 'UI',
  middleware: 'Middleware',
  config: 'Configuration code',
  utilities: 'Utilities',
  tests: 'Tests',
};

/** Layers as boxes, top to bottom in the direction imports point (routes above services above models). */
export function buildLayerDiagram(
  architecture: Pick<ArchitectureResponse, 'layers' | 'layerEdges'>,
  title: string,
  selected: string | null = null,
): Diagram {
  const connected = new Set<string>();
  if (selected) {
    connected.add(selected);
    for (const e of architecture.layerEdges) {
      if (e.source === selected) connected.add(e.target);
      if (e.target === selected) connected.add(e.source);
    }
  }
  const nodes: UnplacedNode[] = architecture.layers.map((l) => ({
    id: l.layer,
    label: LAYER_LABEL[l.layer] ?? l.layer,
    sublabel: plural(l.fileCount, 'file'),
    tone: selected === l.layer ? 'focus' : selected && !connected.has(l.layer) ? 'dim' : 'default',
    data: { layer: l.layer },
  }));
  const edges: DiagramEdge[] = architecture.layerEdges.map((e) => ({
    id: `${e.source}->${e.target}`,
    source: e.source,
    target: e.target,
    label: formatNumber(e.count),
    tone: !selected
      ? 'default'
      : e.source === selected || e.target === selected
        ? 'highlight'
        : 'dim',
    data: { count: e.count },
  }));
  return {
    title,
    note: STATIC_RELATIONSHIPS_NOTE,
    direction: 'TB',
    nodes: layoutWithDagre(nodes, edges, { direction: 'TB', rankSep: 80, nodeSep: 40 }),
    edges,
  };
}

// --- Package dependencies -------------------------------------------------------------------------

export type PackageClass = 'third_party' | 'standard_library' | 'unknown';

export const PACKAGE_CLASS_LABEL: Record<PackageClass, string> = {
  third_party: 'Third-party',
  standard_library: 'Built-in',
  unknown: 'Unknown',
};

const PACKAGE_TONE: Record<PackageClass, NodeTone> = {
  third_party: 'related',
  standard_library: 'default',
  unknown: 'target',
};

export const packageNodeId = (classification: string, name: string) =>
  `pkg:${classification}:${name}`;
export const groupNodeId = (group: string) => `code:${group}`;

export interface PackageGraphOptions {
  classes: ReadonlySet<PackageClass>;
  /** Show at most this many packages, the most imported first. */
  limit: number;
  /** Case-insensitive part of a package name. */
  filter?: string;
  selected?: string | null;
}

/**
 * Two columns: the parts of the code (left) and the packages they import (right). Each edge is
 * one group using one package, labelled with its number of imports.
 */
export function buildPackageDiagram(
  usage: DependenciesResponse['usage'],
  title: string,
  options: PackageGraphOptions,
): Diagram & { packagesShown: number; packagesTotal: number } {
  const needle = options.filter?.trim().toLowerCase() ?? '';
  const rows = usage.filter(
    (u) =>
      u.classification !== 'internal' &&
      options.classes.has(u.classification) &&
      (!needle || u.packageName.toLowerCase().includes(needle)),
  );
  const totals = new Map<string, { name: string; classification: PackageClass; imports: number }>();
  for (const u of rows) {
    const id = packageNodeId(u.classification, u.packageName);
    const t = totals.get(id) ?? {
      name: u.packageName,
      classification: u.classification as PackageClass,
      imports: 0,
    };
    t.imports += u.imports;
    totals.set(id, t);
  }
  const ranked = [...totals.entries()].sort(
    (a, b) => b[1].imports - a[1].imports || a[1].name.localeCompare(b[1].name),
  );
  const shown = new Map(ranked.slice(0, options.limit));
  const visible = rows.filter((u) => shown.has(packageNodeId(u.classification, u.packageName)));

  const groups = new Map<string, number>();
  for (const u of visible) groups.set(u.group, (groups.get(u.group) ?? 0) + u.imports);

  const selected = options.selected ?? null;
  const connected = new Set<string>();
  const edges: DiagramEdge[] = visible.map((u) => {
    const source = groupNodeId(u.group);
    const target = packageNodeId(u.classification, u.packageName);
    const touches = selected === source || selected === target;
    if (touches) connected.add(source).add(target);
    return {
      id: `${source}->${target}`,
      source,
      target,
      label: formatNumber(u.imports),
      tone: !selected ? 'default' : touches ? 'highlight' : 'dim',
      data: { imports: u.imports, files: u.files },
    };
  });
  const toneFor = (id: string, base: NodeTone): NodeTone =>
    !selected ? base : id === selected ? 'focus' : connected.has(id) ? base : 'dim';

  const nodes = [
    ...[...groups.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([group, imports]) => ({
        id: groupNodeId(group),
        label: group,
        sublabel: `your code · ${plural(imports, 'import')}`,
        tone: toneFor(groupNodeId(group), 'default'),
        layer: 0,
        data: { group },
      })),
    ...[...shown.entries()].map(([id, p]) => ({
      id,
      label: p.name,
      sublabel: `${PACKAGE_CLASS_LABEL[p.classification]} · ${plural(p.imports, 'import')}`,
      tone: toneFor(id, PACKAGE_TONE[p.classification]),
      layer: 1,
      data: { packageName: p.name, classification: p.classification },
    })),
  ];
  return {
    title,
    note: STATIC_RELATIONSHIPS_NOTE,
    direction: 'LR',
    nodes: layoutInLayers(nodes, edges, { columnGap: 220, rowGap: 12, maxRows: 40 }),
    edges,
    packagesShown: shown.size,
    packagesTotal: totals.size,
  };
}
