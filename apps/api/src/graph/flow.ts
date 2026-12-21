import type { FlowEdge } from '@onboarder/shared';

export interface FlowGraphEdge {
  source: string;
  target: string;
  line: number;
  importCount: number;
  typeOnly: boolean;
}

export interface FlowResult {
  /** Path -> depth from the entry, in breadth-first order. */
  depths: Map<string, number>;
  edges: FlowEdge[];
  /** Path -> imports not followed (depth limit or node cap). */
  unexplored: Map<string, number>;
  truncated: boolean;
}

/**
 * Breadth-first walk of runtime imports from one entry file. Type-only imports are skipped
 * (they never load). Every import between included files is kept and classified:
 * `tree` (first time the target is reached), `back` (target is an ancestor: a cycle) or `cross`.
 */
export function flowFrom(
  entry: string,
  allEdges: FlowGraphEdge[],
  maxDepth: number,
  maxNodes: number,
): FlowResult {
  const outgoing = new Map<string, FlowGraphEdge[]>();
  for (const edge of allEdges) {
    if (edge.typeOnly) continue;
    const list = outgoing.get(edge.source);
    if (list) list.push(edge);
    else outgoing.set(edge.source, [edge]);
  }
  for (const list of outgoing.values())
    list.sort((a, b) => a.line - b.line || a.target.localeCompare(b.target));

  const depths = new Map<string, number>([[entry, 0]]);
  const parent = new Map<string, string | null>([[entry, null]]);
  const unexplored = new Map<string, number>();
  const treeEdges = new Set<FlowGraphEdge>();
  let truncated = false;
  let frontier = [entry];
  for (let depth = 0; depth < maxDepth && frontier.length > 0; depth++) {
    const next: string[] = [];
    for (const file of frontier) {
      for (const edge of outgoing.get(file) ?? []) {
        if (depths.has(edge.target)) continue;
        if (depths.size >= maxNodes) {
          unexplored.set(file, (unexplored.get(file) ?? 0) + 1);
          truncated = true;
          continue;
        }
        depths.set(edge.target, depth + 1);
        parent.set(edge.target, file);
        treeEdges.add(edge);
        next.push(edge.target);
      }
    }
    frontier = next;
  }

  const isAncestor = (candidate: string, of: string) => {
    for (let at: string | null | undefined = of; at; at = parent.get(at))
      if (at === candidate) return true;
    return false;
  };

  const edges: FlowEdge[] = [];
  for (const file of depths.keys()) {
    for (const edge of outgoing.get(file) ?? []) {
      if (!depths.has(edge.target)) {
        if (depths.get(file)! >= maxDepth) {
          unexplored.set(file, (unexplored.get(file) ?? 0) + 1);
          truncated = true;
        }
        continue;
      }
      edges.push({
        source: edge.source,
        target: edge.target,
        line: edge.line,
        importCount: edge.importCount,
        typeOnly: edge.typeOnly,
        kind: treeEdges.has(edge)
          ? 'tree'
          : isAncestor(edge.target, edge.source)
            ? 'back'
            : 'cross',
      });
    }
  }
  return { depths, edges, unexplored, truncated };
}
