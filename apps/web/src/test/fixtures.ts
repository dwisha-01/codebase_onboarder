import {
  STATIC_REFERENCES_NOTE,
  SYMBOL_IMPACT_BLIND_SPOTS,
  STATIC_RELATIONSHIPS_NOTE,
  EXECUTION_FLOW_NOTE,
  type ArchitectureResponse,
  type DependenciesResponse,
  type FilesResponse,
  type FlowResponse,
  type GraphResponse,
  type ImpactResponse,
  type ModulesResponse,
  type SymbolImpactResponse,
} from '@onboarder/shared';

export const ANALYSIS_ID = '0b5d3c58-0000-4000-8000-0000000000a1';

const node = (
  path: string,
  over: Partial<GraphResponse['nodes'][number]> = {},
): GraphResponse['nodes'][number] => ({
  id: path,
  path,
  language: 'TypeScript',
  kind: 'source',
  role: 'app',
  directory: path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '',
  group: path.split('/')[0]!,
  layer: null,
  fanIn: 0,
  fanOut: 0,
  cycleId: null,
  isEntry: false,
  entryReasons: [],
  ...over,
});

const edge = (
  source: string,
  target: string,
  over: Partial<GraphResponse['edges'][number]> = {},
) => ({
  source,
  target,
  importCount: 1,
  line: 1,
  typeOnly: false,
  ...over,
});

/**
 * main -> top -> {left, right} -> bottom (diamond); x -> y -> z -> x (cycle);
 * p -> q type-only; lonely.ts has no imports.
 */
export const GRAPH: GraphResponse = {
  note: STATIC_RELATIONSHIPS_NOTE,
  nodes: [
    node('src/main.ts', { isEntry: true, entryReasons: ['package.json main'], fanOut: 1 }),
    node('src/top.ts', { fanIn: 1, fanOut: 2 }),
    node('src/left.ts', { fanIn: 1, fanOut: 1 }),
    node('src/right.ts', { fanIn: 1, fanOut: 1 }),
    node('src/bottom.ts', { fanIn: 2 }),
    node('src/cycle/x.ts', { cycleId: 1, fanIn: 1, fanOut: 1 }),
    node('src/cycle/y.ts', { cycleId: 1, fanIn: 1, fanOut: 1 }),
    node('src/cycle/z.ts', { cycleId: 1, fanIn: 1, fanOut: 1 }),
    node('src/types/p.ts', { fanOut: 1 }),
    node('src/types/q.ts', { fanIn: 1 }),
    node('src/lonely.ts'),
  ],
  edges: [
    edge('src/main.ts', 'src/top.ts'),
    edge('src/top.ts', 'src/left.ts'),
    edge('src/top.ts', 'src/right.ts', { line: 2 }),
    edge('src/left.ts', 'src/bottom.ts'),
    edge('src/right.ts', 'src/bottom.ts'),
    edge('src/cycle/x.ts', 'src/cycle/y.ts'),
    edge('src/cycle/y.ts', 'src/cycle/z.ts'),
    edge('src/cycle/z.ts', 'src/cycle/x.ts'),
    edge('src/types/p.ts', 'src/types/q.ts', { typeOnly: true }),
  ],
  cycles: [{ id: 1, size: 3, files: ['src/cycle/x.ts', 'src/cycle/y.ts', 'src/cycle/z.ts'] }],
  totals: { nodes: 11, edges: 9 },
  matched: { nodes: 11, edges: 9 },
  truncated: false,
  limits: { maxNodes: 300, maxEdges: 5000 },
};

export const FLOW: FlowResponse = {
  note: STATIC_RELATIONSHIPS_NOTE,
  flowNote: EXECUTION_FLOW_NOTE,
  entry: 'src/main.ts',
  depth: 3,
  entryPoints: [{ path: 'src/main.ts', reasons: ['package.json main'] }],
  nodes: [
    {
      path: 'src/main.ts',
      depth: 0,
      language: 'TypeScript',
      role: 'app',
      fanOut: 1,
      isEntry: true,
      unexplored: 0,
    },
    {
      path: 'src/top.ts',
      depth: 1,
      language: 'TypeScript',
      role: 'app',
      fanOut: 2,
      isEntry: false,
      unexplored: 0,
    },
    {
      path: 'src/left.ts',
      depth: 2,
      language: 'TypeScript',
      role: 'app',
      fanOut: 1,
      isEntry: false,
      unexplored: 0,
    },
    {
      path: 'src/right.ts',
      depth: 2,
      language: 'TypeScript',
      role: 'app',
      fanOut: 1,
      isEntry: false,
      unexplored: 0,
    },
    {
      path: 'src/bottom.ts',
      depth: 3,
      language: 'TypeScript',
      role: 'app',
      fanOut: 0,
      isEntry: false,
      unexplored: 2,
    },
  ],
  edges: [
    {
      source: 'src/main.ts',
      target: 'src/top.ts',
      line: 1,
      importCount: 1,
      typeOnly: false,
      kind: 'tree',
    },
    {
      source: 'src/top.ts',
      target: 'src/left.ts',
      line: 1,
      importCount: 1,
      typeOnly: false,
      kind: 'tree',
    },
    {
      source: 'src/top.ts',
      target: 'src/right.ts',
      line: 2,
      importCount: 1,
      typeOnly: false,
      kind: 'tree',
    },
    {
      source: 'src/left.ts',
      target: 'src/bottom.ts',
      line: 1,
      importCount: 1,
      typeOnly: false,
      kind: 'tree',
    },
    {
      source: 'src/right.ts',
      target: 'src/bottom.ts',
      line: 1,
      importCount: 1,
      typeOnly: false,
      kind: 'cross',
    },
    {
      source: 'src/bottom.ts',
      target: 'src/main.ts',
      line: 3,
      importCount: 1,
      typeOnly: false,
      kind: 'back',
    },
  ],
  truncated: true,
};

export const MODULES: ModulesResponse = {
  note: STATIC_RELATIONSHIPS_NOTE,
  level: 1,
  groups: [
    {
      id: 'src',
      fileCount: 30,
      files: Array.from({ length: 30 }, (_, i) => ({
        path: `src/f${String(i).padStart(2, '0')}.ts`,
        language: 'TypeScript',
        fanIn: 0,
        fanOut: 0,
      })),
      filesTruncated: false,
      internalEdges: 12,
      languages: ['TypeScript'],
    },
    {
      id: 'test',
      fileCount: 2,
      files: [
        { path: 'test/a.test.ts', language: 'TypeScript', fanIn: 0, fanOut: 1 },
        { path: 'test/b.test.ts', language: 'TypeScript', fanIn: 0, fanOut: 1 },
      ],
      filesTruncated: false,
      internalEdges: 0,
      languages: ['TypeScript'],
    },
  ],
  edges: [
    {
      source: 'test',
      target: 'src',
      count: 2,
      imports: [
        { source: 'test/a.test.ts', target: 'src/f00.ts', line: 1, typeOnly: false },
        { source: 'test/b.test.ts', target: 'src/f01.ts', line: 4, typeOnly: true },
      ],
      importsTruncated: false,
    },
  ],
  totals: { files: 32, edges: 14 },
};

/** Impact of changing bottom.ts in a graph with a diamond (main -> top -> {left,right} -> bottom) and a cycle through main. */
export const IMPACT: ImpactResponse = {
  note: STATIC_RELATIONSHIPS_NOTE,
  target: 'src/bottom.ts',
  maxDepth: 3,
  affected: [
    { path: 'src/right.ts', distance: 1, chain: ['src/right.ts', 'src/bottom.ts'] },
    { path: 'src/left.ts', distance: 1, chain: ['src/left.ts', 'src/bottom.ts'] },
    { path: 'src/top.ts', distance: 2, chain: ['src/top.ts', 'src/left.ts', 'src/bottom.ts'] },
    {
      path: 'src/main.ts',
      distance: 3,
      chain: ['src/main.ts', 'src/top.ts', 'src/left.ts', 'src/bottom.ts'],
    },
  ],
  moreBeyondMaxDepth: true,
};

export const ARCHITECTURE: ArchitectureResponse = {
  note: STATIC_RELATIONSHIPS_NOTE,
  layers: [],
  groups: [],
  technologies: [],
  entryPoints: [{ path: 'src/main.ts', reasons: ['package.json main'] }],
  layerEdges: [],
};

/** A repository with routes -> services -> models. */
export const LAYERED_ARCHITECTURE: ArchitectureResponse = {
  ...ARCHITECTURE,
  layers: [
    {
      layer: 'routes',
      fileCount: 2,
      files: ['src/routes/notes.ts', 'src/routes/users.ts'],
      evidence: ['in a "routes" folder'],
    },
    {
      layer: 'services',
      fileCount: 1,
      files: ['src/services/notes.ts'],
      evidence: ['in a "services" folder'],
    },
    {
      layer: 'models',
      fileCount: 1,
      files: ['src/models/note.ts'],
      evidence: ['in a "models" folder'],
    },
  ],
  layerEdges: [
    { source: 'routes', target: 'services', count: 3 },
    { source: 'services', target: 'models', count: 1 },
  ],
};

export const DEPENDENCIES: DependenciesResponse = {
  note: STATIC_RELATIONSHIPS_NOTE,
  totals: { internal: 4, third_party: 4, standard_library: 1 },
  declared: [
    {
      manifest: 'package.json',
      ecosystem: 'npm',
      packageName: 'notes',
      error: null,
      dependencies: [
        { name: 'express', version: '^4.18.0', scope: 'runtime' },
        { name: 'lodash', version: '^4.17.0', scope: 'runtime' },
      ],
    },
  ],
  external: [
    {
      packageName: 'express',
      classification: 'third_party',
      importCount: 3,
      fileCount: 3,
      sampleFiles: ['src/main.ts', 'src/routes/notes.ts'],
    },
    {
      packageName: 'lodash',
      classification: 'third_party',
      importCount: 1,
      fileCount: 1,
      sampleFiles: ['src/services/notes.ts'],
    },
    {
      packageName: 'fs',
      classification: 'standard_library',
      importCount: 1,
      fileCount: 1,
      sampleFiles: ['src/main.ts'],
    },
  ],
  internal: { imports: 4, edges: 4, filesWithImports: 3 },
  internalImports: [],
  internalImportsTruncated: false,
  unknown: [],
  unknownTruncated: false,
  usage: [
    {
      group: 'src/routes',
      packageName: 'express',
      classification: 'third_party',
      imports: 2,
      files: 2,
    },
    { group: 'src', packageName: 'express', classification: 'third_party', imports: 1, files: 1 },
    {
      group: 'src/services',
      packageName: 'lodash',
      classification: 'third_party',
      imports: 1,
      files: 1,
    },
    { group: 'src', packageName: 'fs', classification: 'standard_library', imports: 1, files: 1 },
  ],
};

export const FILES: FilesResponse = {
  files: GRAPH.nodes.map((n) => ({
    path: n.path,
    language: 'TypeScript',
    kind: 'source',
    role: 'app',
    sizeBytes: 100,
    lineCount: 5,
    textRetained: true,
    textOmittedReason: null,
    parser: 'typescript',
    parseStatus: 'parsed',
  })),
  omitted: [],
};

/** bottom() in src/bottom.ts: used by left and right (direct), and through left by top. */
export const SYMBOL_IMPACT: SymbolImpactResponse = {
  note: STATIC_REFERENCES_NOTE,
  support: 'symbol',
  unsupportedReason: null,
  target: {
    path: 'src/bottom.ts',
    symbol: 'bottom',
    kind: 'function',
    startLine: 2,
    endLine: 4,
    exported: true,
    language: 'TypeScript',
    parser: 'typescript',
  },
  maxDepth: 3,
  references: [
    {
      path: 'src/left.ts',
      line: 3,
      localName: 'bottom',
      member: null,
      enclosingSymbol: 'left',
      sameFile: false,
      role: 'app',
    },
    {
      path: 'src/right.ts',
      line: 4,
      localName: 'down',
      member: null,
      enclosingSymbol: 'right',
      sameFile: false,
      role: 'app',
    },
  ],
  reexportedBy: [{ path: 'src/index.ts', line: 1 }],
  dependents: [
    {
      id: 'src/left.ts#left',
      path: 'src/left.ts',
      symbol: 'left',
      kind: 'function',
      distance: 1,
      via: { line: 3, localName: 'bottom' },
      chain: [
        { path: 'src/left.ts', symbol: 'left' },
        { path: 'src/bottom.ts', symbol: 'bottom' },
      ],
      role: 'app',
      isEntryFile: false,
      topLevel: false,
    },
    {
      id: 'src/right.ts#right',
      path: 'src/right.ts',
      symbol: 'right',
      kind: 'function',
      distance: 1,
      via: { line: 4, localName: 'down' },
      chain: [
        { path: 'src/right.ts', symbol: 'right' },
        { path: 'src/bottom.ts', symbol: 'bottom' },
      ],
      role: 'app',
      isEntryFile: false,
      topLevel: false,
    },
    {
      id: 'src/top.ts#top',
      path: 'src/top.ts',
      symbol: 'top',
      kind: 'function',
      distance: 2,
      via: { line: 4, localName: 'left' },
      chain: [
        { path: 'src/top.ts', symbol: 'top' },
        { path: 'src/left.ts', symbol: 'left' },
        { path: 'src/bottom.ts', symbol: 'bottom' },
      ],
      role: 'app',
      isEntryFile: false,
      topLevel: false,
    },
  ],
  edges: [
    { source: 'src/left.ts#left', target: 'src/bottom.ts#bottom', line: 3 },
    { source: 'src/right.ts#right', target: 'src/bottom.ts#bottom', line: 4 },
    { source: 'src/top.ts#top', target: 'src/left.ts#left', line: 4 },
    { source: 'src/bottom.ts#bottom', target: 'src/top.ts#top', line: 3 },
  ],
  moreBeyondMaxDepth: false,
  truncated: false,
  safety: {
    level: 'medium',
    dependentFiles: 3,
    directDependents: 2,
    transitiveDependents: 1,
    testFiles: [],
    isEntryFile: false,
    entryReasons: [],
    endpoints: [],
    summary:
      '3 other files depend on it (2 direct uses). No test references it: consider adding one before changing it.',
  },
  blindSpots: [...SYMBOL_IMPACT_BLIND_SPOTS],
};

/** A fetch stub answering API paths from a table; anything else is a 404 API error. */
export function apiFetch(routes: Record<string, unknown>) {
  return async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost');
    const suffix = url.pathname.replace(/^\/api\/repositories\/[^/]+/, '');
    if (suffix in routes) return Response.json(routes[suffix]);
    return Response.json({ error: { code: 'not_found', message: 'Not found' } }, { status: 404 });
  };
}
