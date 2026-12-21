export interface ImpactedFile {
  path: string;
  distance: number;
  /** [affected file, ..., target]: each file imports the next one. */
  chain: string[];
}

export interface ImpactResult {
  affected: ImpactedFile[];
  moreBeyondMaxDepth: boolean;
}

/**
 * Files that (transitively) import `target`, found by breadth-first search over reversed import edges.
 * Each file is visited once, so cycles cannot cause loops; distances are shortest paths. Neighbours are
 * visited in path order, so results and chains are deterministic.
 */
export function impactOf(
  target: string,
  edges: { source: string; target: string }[],
  maxDepth: number,
): ImpactResult {
  const importers = new Map<string, string[]>();
  for (const edge of edges) {
    const list = importers.get(edge.target);
    if (list) list.push(edge.source);
    else importers.set(edge.target, [edge.source]);
  }
  for (const list of importers.values()) list.sort();

  const via = new Map<string, string>(); // affected file -> the file it imports on the way to target
  const distance = new Map<string, number>([[target, 0]]);
  let frontier = [target];
  let moreBeyondMaxDepth = false;

  for (let depth = 1; frontier.length > 0; depth++) {
    const next: string[] = [];
    for (const file of frontier) {
      for (const importer of importers.get(file) ?? []) {
        if (distance.has(importer)) continue;
        if (depth > maxDepth) {
          moreBeyondMaxDepth = true;
          continue;
        }
        distance.set(importer, depth);
        via.set(importer, file);
        next.push(importer);
      }
    }
    if (depth > maxDepth) break;
    frontier = next;
  }

  const affected: ImpactedFile[] = [];
  for (const [file, d] of distance) {
    if (file === target) continue;
    const chain = [file];
    let current = file;
    while (current !== target) {
      current = via.get(current)!;
      chain.push(current);
    }
    affected.push({ path: file, distance: d, chain });
  }
  affected.sort(
    (a, b) => a.distance - b.distance || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
  );
  return { affected, moreBeyondMaxDepth };
}
