import {
  roleOf,
  type FileRole,
  type SymbolDependent,
  type SymbolImpactResponse,
  type SymbolReference,
} from '@onboarder/shared';

/** Rows the traversal needs, loaded once per request by the read service. */
export interface SymbolRow {
  path: string;
  name: string;
  kind: string;
  startLine: number;
  endLine: number;
  exported: boolean;
  parent: string | null;
}
export interface CrossFileRefRow {
  sourceFile: string;
  sourceLine: number;
  localName: string;
  member: string | null;
  targetFile: string;
  targetSymbol: string;
}
export interface LocalRefRow {
  path: string;
  name: string;
  line: number;
}
export interface EndpointRow {
  path: string;
  line: number;
  method: string;
  route: string;
  handler: string | null;
}
export interface FileInfo {
  kind: string;
  isEntry: boolean;
  entryReasons: string[];
}

export interface SymbolImpactInput {
  target: SymbolRow;
  symbols: SymbolRow[];
  crossFileRefs: CrossFileRefRow[];
  localRefs: LocalRefRow[];
  endpoints: EndpointRow[];
  files: Map<string, FileInfo>;
  maxDepth: number;
  maxDependents?: number;
}

export type SymbolImpactResult = Pick<
  SymbolImpactResponse,
  'references' | 'dependents' | 'edges' | 'moreBeyondMaxDepth' | 'truncated' | 'safety'
>;

const MAX_DEPENDENTS = 500;

interface Use {
  path: string;
  line: number;
  localName: string;
  member: string | null;
  sameFile: boolean;
}

interface Node {
  id: string;
  path: string;
  symbol: string;
  /** Names under which other code refers to this node (see usesOf). */
  member: boolean;
}

const nodeId = (path: string, symbol: string | null) => `${path}#${symbol ?? ''}`;

/**
 * Symbol-level change impact by static references: who uses a symbol, then who uses those users,
 * up to maxDepth. A use is attributed to the top-level symbol (function, class, variable) whose
 * lines contain it; a use outside any symbol belongs to the top level of the file and is not
 * followed further. Cross-file uses come from resolved imports (aliases, default exports and
 * re-export chains already resolved to the declaring symbol); same-file uses come from
 * identifier references. Visited nodes are never revisited, so cycles terminate.
 */
export function symbolImpact(input: SymbolImpactInput): SymbolImpactResult {
  const maxDependents = input.maxDependents ?? MAX_DEPENDENTS;
  const topLevelByFile = new Map<string, SymbolRow[]>();
  const kindOf = new Map<string, string>();
  for (const s of input.symbols) {
    if (s.parent !== null) continue;
    const list = topLevelByFile.get(s.path) ?? [];
    list.push(s);
    topLevelByFile.set(s.path, list);
    if (!kindOf.has(nodeId(s.path, s.name))) kindOf.set(nodeId(s.path, s.name), s.kind);
  }
  const enclosing = (path: string, line: number): SymbolRow | null => {
    let best: SymbolRow | null = null;
    for (const s of topLevelByFile.get(path) ?? []) {
      if (s.startLine > line || s.endLine < line) continue;
      if (!best || s.endLine - s.startLine < best.endLine - best.startLine) best = s;
    }
    return best;
  };

  // Index cross-file references by exact target and by top-level name ("Cls.method" -> "Cls").
  const exact = new Map<string, CrossFileRefRow[]>();
  const byTop = new Map<string, CrossFileRefRow[]>();
  const push = (map: Map<string, CrossFileRefRow[]>, key: string, row: CrossFileRefRow) => {
    const list = map.get(key);
    if (list) list.push(row);
    else map.set(key, [row]);
  };
  for (const r of input.crossFileRefs) {
    push(exact, nodeId(r.targetFile, r.targetSymbol), r);
    const top = r.targetSymbol.split('.')[0]!;
    push(byTop, nodeId(r.targetFile, top), r);
  }
  const localByName = new Map<string, LocalRefRow[]>();
  for (const r of input.localRefs) {
    const key = nodeId(r.path, r.name);
    const list = localByName.get(key);
    if (list) list.push(r);
    else localByName.set(key, [r]);
  }

  /** Every place that uses a node: cross-file references, then same-file uses, by position. */
  const usesOf = (node: Node): Use[] => {
    const cross = node.member ? (exact.get(node.id) ?? []) : (byTop.get(node.id) ?? []); // a class also counts uses of its members
    const uses: Use[] = cross.map((r) => ({
      path: r.sourceFile,
      line: r.sourceLine,
      localName: r.localName,
      member: r.member,
      sameFile: false,
    }));
    if (!node.member) {
      for (const r of localByName.get(node.id) ?? [])
        uses.push({ path: r.path, line: r.line, localName: r.name, member: null, sameFile: true });
    }
    const seen = new Set<string>();
    return uses
      .filter((u) => {
        const key = `${u.path}:${u.line}:${u.localName}:${u.member ?? ''}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
  };

  const role = (path: string): FileRole => roleOf(path, input.files.get(path)?.kind ?? 'source');
  const target = input.target;
  const rootSymbol = target.parent ? `${target.parent}.${target.name}` : target.name;
  const root: Node = {
    id: nodeId(target.path, rootSymbol),
    path: target.path,
    symbol: rootSymbol,
    member: target.parent !== null,
  };

  const rootUses = usesOf(root);
  const references: SymbolReference[] = rootUses.map((u) => ({
    path: u.path,
    line: u.line,
    localName: u.localName,
    member: u.member,
    enclosingSymbol: enclosing(u.path, u.line)?.name ?? null,
    sameFile: u.sameFile,
    role: role(u.path),
  }));

  const dependents = new Map<string, SymbolDependent>();
  const chains = new Map<string, SymbolDependent['chain']>([
    [root.id, [{ path: root.path, symbol: root.symbol }]],
  ]);
  const edges = new Map<string, { source: string; target: string; line: number }>();
  /** Top-level uses at a given file:line, for matching route registrations to handlers. */
  const topLevelUses: { path: string; line: number; localName: string; target: string }[] = [];
  let truncated = false;
  let moreBeyondMaxDepth = false;

  let frontier: Node[] = [root];
  for (let distance = 1; distance <= input.maxDepth && frontier.length > 0; distance++) {
    const next: Node[] = [];
    for (const node of frontier) {
      const uses = node === root ? rootUses : usesOf(node);
      for (const use of uses) {
        const owner = enclosing(use.path, use.line);
        const depId = nodeId(use.path, owner?.name ?? null);
        if (depId === node.id) continue; // recursion inside the symbol itself
        if (!owner) topLevelUses.push({ ...use, target: node.id });
        const edgeKey = `${depId}->${node.id}`;
        if (!edges.has(edgeKey))
          edges.set(edgeKey, { source: depId, target: node.id, line: use.line });
        if (depId === root.id || dependents.has(depId)) continue;
        if (dependents.size >= maxDependents) {
          truncated = true;
          continue;
        }
        const chain = [{ path: use.path, symbol: owner?.name ?? null }, ...chains.get(node.id)!];
        chains.set(depId, chain);
        const info = input.files.get(use.path);
        dependents.set(depId, {
          id: depId,
          path: use.path,
          symbol: owner?.name ?? null,
          kind: owner?.kind ?? null,
          distance,
          via: { line: use.line, localName: use.localName },
          chain,
          role: role(use.path),
          isEntryFile: info?.isEntry ?? false,
          topLevel: !owner,
        });
        if (owner) next.push({ id: depId, path: use.path, symbol: owner.name, member: false });
      }
    }
    frontier = next;
  }
  // Anything left past the depth limit that would add a new dependent?
  for (const node of frontier) {
    if (moreBeyondMaxDepth) break;
    for (const use of usesOf(node)) {
      const depId = nodeId(use.path, enclosing(use.path, use.line)?.name ?? null);
      if (depId !== node.id && depId !== root.id && !dependents.has(depId)) {
        moreBeyondMaxDepth = true;
        break;
      }
    }
  }

  const list = [...dependents.values()].sort(
    (a, b) => a.distance - b.distance || a.id.localeCompare(b.id),
  );
  return {
    references,
    dependents: list,
    edges: [...edges.values()],
    moreBeyondMaxDepth,
    truncated,
    safety: safetyHint(input, root, list, topLevelUses),
  };
}

const handlerNames = (handler: string | null): string[] => {
  if (!handler) return [];
  const parts = handler.split('.');
  return [handler, parts[0]!, parts[parts.length - 1]!];
};

function safetyHint(
  input: SymbolImpactInput,
  root: Node,
  dependents: SymbolDependent[],
  topLevelUses: { path: string; line: number; localName: string; target: string }[],
): NonNullable<SymbolImpactResult['safety']> {
  const target = input.target;
  const otherFiles = new Set(dependents.map((d) => d.path).filter((p) => p !== target.path));
  const testFiles = [
    ...new Set(dependents.filter((d) => d.role === 'test').map((d) => d.path)),
  ].sort();
  const info = input.files.get(target.path);
  const nodes = new Map<string, { path: string; symbol: string }>([
    [root.id, { path: root.path, symbol: target.name }],
  ]);
  for (const d of dependents) if (d.symbol) nodes.set(d.id, { path: d.path, symbol: d.symbol });
  const symbolsByNode = new Map<string, SymbolRow>();
  for (const s of input.symbols) {
    const id = nodeId(s.path, s.parent ? `${s.parent}.${s.name}` : s.name);
    if (nodes.has(id) && !symbolsByNode.has(id)) symbolsByNode.set(id, s);
  }

  // An endpoint uses a node when its handler is that symbol in the same file, when the route
  // registration line itself references the node (app.get('/x', handler) with handler imported),
  // or when the route is registered inside the node (a router factory with inline handlers).
  const endpoints: NonNullable<SymbolImpactResult['safety']>['endpoints'] = [];
  for (const e of input.endpoints) {
    const names = handlerNames(e.handler);
    let matched: string | null = null;
    for (const [id, n] of nodes) {
      if (n.path === e.path && e.handler && (e.handler === n.symbol || names.at(-1) === n.symbol)) {
        matched = id;
        break;
      }
    }
    if (!matched) {
      const use = topLevelUses.find(
        (u) => u.path === e.path && u.line === e.line && names.includes(u.localName),
      );
      if (use) matched = use.target;
    }
    if (!matched) {
      for (const [id, n] of nodes) {
        const decl = symbolsByNode.get(id);
        if (n.path === e.path && decl && decl.startLine <= e.line && e.line <= decl.endLine) {
          matched = id;
          break;
        }
      }
    }
    if (matched)
      endpoints.push({
        method: e.method,
        route: e.route,
        path: e.path,
        line: e.line,
        handler: e.handler,
        direct: matched === root.id,
      });
  }

  const direct = dependents.filter((d) => d.distance === 1).length;
  const level =
    endpoints.length > 0 || info?.isEntry || otherFiles.size >= 10
      ? 'high'
      : otherFiles.size >= 3 || (otherFiles.size > 0 && testFiles.length === 0)
        ? 'medium'
        : 'low';
  const parts: string[] = [];
  parts.push(
    otherFiles.size === 0
      ? 'No other file references it statically.'
      : `${otherFiles.size} other file${otherFiles.size === 1 ? '' : 's'} depend${otherFiles.size === 1 ? 's' : ''} on it (${direct} direct use${direct === 1 ? '' : 's'}).`,
  );
  if (otherFiles.size > 0)
    parts.push(
      testFiles.length > 0
        ? `${testFiles.length} test file${testFiles.length === 1 ? '' : 's'} reference${testFiles.length === 1 ? 's' : ''} it.`
        : 'No test references it: consider adding one before changing it.',
    );
  if (endpoints.length > 0)
    parts.push(
      `It handles or feeds ${endpoints.length} HTTP endpoint${endpoints.length === 1 ? '' : 's'}.`,
    );
  if (info?.isEntry) parts.push('Its file is a detected entry point.');
  return {
    level,
    dependentFiles: otherFiles.size,
    directDependents: direct,
    transitiveDependents: dependents.length - direct,
    testFiles,
    isEntryFile: info?.isEntry ?? false,
    entryReasons: info?.entryReasons ?? [],
    endpoints,
    summary: parts.join(' '),
  };
}
