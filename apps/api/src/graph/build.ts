import path from 'node:path';
import type { FileKind } from '../ingestion/languages.js';

const posix = path.posix;

export interface GraphFile {
  path: string;
  language: string | null;
  kind: FileKind;
}

/** An internal import whose target was resolved (a file, or a directory ending in "/"). */
export interface GraphImport {
  from: string;
  line: number;
  resolvedPath: string;
  typeOnly?: boolean;
}

export interface GraphEdgeData {
  source: string;
  target: string;
  importCount: number;
  line: number;
  /** True when every import behind this edge is type-only (never loaded at run time). */
  typeOnly: boolean;
}

export interface GraphNodeData {
  path: string;
  language: string | null;
  kind: FileKind;
  directory: string;
  fanIn: number;
  fanOut: number;
  cycleId: number | null;
}

export interface DependencyGraph {
  nodes: GraphNodeData[];
  edges: GraphEdgeData[];
  /** Strongly connected components with more than one file (ignoring type-only edges), largest first. */
  cycles: string[][];
}

export const dirOf = (p: string): string => {
  const d = posix.dirname(p);
  return d === '.' ? '' : d;
};

const byString = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Files a directory import (Go package, Java wildcard, Python namespace package) stands for. */
function expandDirectory(
  dir: string,
  importer: GraphFile,
  filesByDir: Map<string, GraphFile[]>,
): string[] {
  const extension = posix.extname(importer.path);
  return (filesByDir.get(dir) ?? [])
    .filter(
      (f) =>
        f.kind === 'source' && posix.extname(f.path) === extension && !f.path.endsWith('_test.go'),
    )
    .map((f) => f.path);
}

/**
 * Builds the file dependency graph: nodes are source files (plus any other file an import points to),
 * edges are internal imports. Self-imports are ignored. Computes fan-in, fan-out and cycles.
 */
export function buildDependencyGraph(files: GraphFile[], imports: GraphImport[]): DependencyGraph {
  const fileByPath = new Map(files.map((f) => [f.path, f]));
  const filesByDir = new Map<string, GraphFile[]>();
  for (const file of files) {
    const dir = dirOf(file.path);
    const list = filesByDir.get(dir);
    if (list) list.push(file);
    else filesByDir.set(dir, [file]);
  }

  const edgeMap = new Map<string, GraphEdgeData>();
  for (const imp of imports) {
    const importer = fileByPath.get(imp.from);
    if (!importer) continue;
    const targets = imp.resolvedPath.endsWith('/')
      ? expandDirectory(
          imp.resolvedPath === '/' ? '' : imp.resolvedPath.slice(0, -1),
          importer,
          filesByDir,
        )
      : fileByPath.has(imp.resolvedPath)
        ? [imp.resolvedPath]
        : [];
    for (const target of targets) {
      if (target === imp.from) continue;
      const key = `${imp.from}\0${target}`;
      const existing = edgeMap.get(key);
      if (existing) {
        existing.importCount++;
        existing.line = Math.min(existing.line, imp.line);
        existing.typeOnly = existing.typeOnly && !!imp.typeOnly;
      } else {
        edgeMap.set(key, {
          source: imp.from,
          target,
          importCount: 1,
          line: imp.line,
          typeOnly: !!imp.typeOnly,
        });
      }
    }
  }
  const edges = [...edgeMap.values()].sort(
    (a, b) => byString(a.source, b.source) || byString(a.target, b.target),
  );

  const nodePaths = new Set(files.filter((f) => f.kind === 'source').map((f) => f.path));
  for (const edge of edges) {
    nodePaths.add(edge.source);
    nodePaths.add(edge.target);
  }
  const fanIn = new Map<string, number>();
  const fanOut = new Map<string, number>();
  for (const edge of edges) {
    fanOut.set(edge.source, (fanOut.get(edge.source) ?? 0) + 1);
    fanIn.set(edge.target, (fanIn.get(edge.target) ?? 0) + 1);
  }

  const sortedPaths = [...nodePaths].sort(byString);
  // Type-only imports never load at run time, so they cannot form a runtime import cycle.
  const cycles = findCycles(
    sortedPaths,
    edges.filter((e) => !e.typeOnly),
  );
  const cycleOf = new Map<string, number>();
  cycles.forEach((cycle, index) => cycle.forEach((p) => cycleOf.set(p, index + 1)));

  const nodes = sortedPaths.map((p) => {
    const file = fileByPath.get(p)!;
    return {
      path: p,
      language: file.language,
      kind: file.kind,
      directory: dirOf(p),
      fanIn: fanIn.get(p) ?? 0,
      fanOut: fanOut.get(p) ?? 0,
      cycleId: cycleOf.get(p) ?? null,
    };
  });
  return { nodes, edges, cycles };
}

/**
 * Tarjan's strongly connected components, iterative (no recursion, so deep graphs cannot overflow the
 * stack). Returns components with at least two files, each sorted, largest first.
 */
export function findCycles(
  nodes: string[],
  edges: { source: string; target: string }[],
): string[][] {
  const adjacency = new Map<string, string[]>(nodes.map((n) => [n, []]));
  for (const edge of edges) adjacency.get(edge.source)?.push(edge.target);
  for (const list of adjacency.values()) list.sort(byString);

  let index = 0;
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const components: string[][] = [];

  for (const start of nodes) {
    if (indices.has(start)) continue;
    const work: { node: string; next: number }[] = [{ node: start, next: 0 }];
    indices.set(start, index);
    lowlink.set(start, index);
    index++;
    stack.push(start);
    onStack.add(start);

    while (work.length > 0) {
      const frame = work[work.length - 1]!;
      const neighbours = adjacency.get(frame.node) ?? [];
      if (frame.next < neighbours.length) {
        const next = neighbours[frame.next++]!;
        if (!indices.has(next)) {
          indices.set(next, index);
          lowlink.set(next, index);
          index++;
          stack.push(next);
          onStack.add(next);
          work.push({ node: next, next: 0 });
        } else if (onStack.has(next)) {
          lowlink.set(frame.node, Math.min(lowlink.get(frame.node)!, indices.get(next)!));
        }
        continue;
      }
      work.pop();
      const parent = work[work.length - 1];
      if (parent)
        lowlink.set(parent.node, Math.min(lowlink.get(parent.node)!, lowlink.get(frame.node)!));
      if (lowlink.get(frame.node) === indices.get(frame.node)) {
        const component: string[] = [];
        let member: string;
        do {
          member = stack.pop()!;
          onStack.delete(member);
          component.push(member);
        } while (member !== frame.node);
        if (component.length > 1) components.push(component.sort(byString));
      }
    }
  }
  return components.sort((a, b) => b.length - a.length || byString(a[0]!, b[0]!));
}
