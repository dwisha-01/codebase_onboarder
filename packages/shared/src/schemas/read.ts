import { z } from 'zod';
import { AnalysisStageSchema } from '../repository.js';
import { FileRoleSchema } from '../roles.js';

/** Every response about relationships carries this note: results come from reading code, not running it. */
export const STATIC_RELATIONSHIPS_NOTE =
  'Detected static relationships, not runtime behavior.' as const;
const Note = z.literal(STATIC_RELATIONSHIPS_NOTE);

export const FileKindSchema = z.enum([
  'source',
  'documentation',
  'configuration',
  'manifest',
  'other',
]);
export type FileKind = z.infer<typeof FileKindSchema>;

/**
 * A repository-relative path as stored by the scanner: forward slashes, no leading slash, no "." or ".."
 * segments, no backslashes, drive letters or NUL bytes. Anything else is rejected before any lookup.
 */
export const RepoPathSchema = z
  .string()
  .min(1)
  .max(1024)
  .refine((p) => !p.includes('\0'), 'Path contains a NUL byte.')
  .refine((p) => !p.includes('\\'), 'Use forward slashes in paths.')
  .refine(
    (p) => !p.startsWith('/') && !/^[A-Za-z]:/.test(p),
    'Path must be relative to the repository root.',
  )
  .refine(
    (p) => p.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..'),
    'Path must not contain empty, "." or ".." segments.',
  );

// --- Recent analyses -------------------------------------------------------------

export const AnalysisSummarySchema = z.object({
  analysisId: z.string(),
  repoUrl: z.string(),
  owner: z.string(),
  name: z.string(),
  requestedRef: z.string().nullable(),
  resolvedRef: z.string().nullable(),
  commitSha: z.string().nullable(),
  stage: AnalysisStageSchema,
  createdAt: z.string(),
});
export type AnalysisSummary = z.infer<typeof AnalysisSummarySchema>;

export const RecentAnalysesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export const RecentAnalysesResponseSchema = z.object({ analyses: z.array(AnalysisSummarySchema) });
export type RecentAnalysesResponse = z.infer<typeof RecentAnalysesResponseSchema>;

// --- Shared pieces ----------------------------------------------------------------

export const EvidenceSchema = z.object({ path: z.string(), reason: z.string() });

export const TechnologySignalSchema = z.object({
  name: z.string(),
  category: z.string(),
  evidence: z.array(EvidenceSchema),
});
export type TechnologySignal = z.infer<typeof TechnologySignalSchema>;

export const EntryPointSchema = z.object({ path: z.string(), reasons: z.array(z.string()) });
export type EntryPoint = z.infer<typeof EntryPointSchema>;

export const RunSignalSchema = z.object({
  kind: z.string(),
  name: z.string().nullable(),
  value: z.string().nullable(),
  path: z.string(),
  line: z.number().int().nullable(),
});

// --- Overview -----------------------------------------------------------------------

export const OverviewQuerySchema = z.object({
  /** app: only application source (no tests, examples, docs, config); all: every file. */
  scope: z.enum(['app', 'all']).default('app'),
});

export const OverviewResponseSchema = z.object({
  note: Note,
  analysis: AnalysisSummarySchema,
  scope: z.enum(['app', 'all']),
  summary: z.string(),
  counts: z.object({
    files: z.number().int(),
    sourceFiles: z.number().int(),
    omittedFiles: z.number().int(),
    lines: z.number().int(),
    symbols: z.number().int(),
    exportedSymbols: z.number().int(),
    endpoints: z.number().int(),
    imports: z.number().int(),
    internalImports: z.number().int(),
    thirdPartyImports: z.number().int(),
    standardLibraryImports: z.number().int(),
    unknownImports: z.number().int(),
    internalEdges: z.number().int(),
    cycles: z.number().int(),
    entryPoints: z.number().int(),
  }),
  filesByKind: z.array(z.object({ kind: FileKindSchema, count: z.number().int() })),
  filesByRole: z.array(z.object({ role: FileRoleSchema, count: z.number().int() })),
  languages: z.array(
    z.object({ language: z.string(), files: z.number().int(), lines: z.number().int() }),
  ),
  technologies: z.array(TechnologySignalSchema),
  entryPoints: z.array(EntryPointSchema),
  runSignals: z.array(RunSignalSchema),
  /** What a newcomer should open first, within the chosen scope. */
  startHere: z.object({
    /** Files that the most other files import (static import edges), at most 5. */
    mostConnected: z.array(
      z.object({ path: z.string(), fanIn: z.number().int(), fanOut: z.number().int() }),
    ),
    /** Detected HTTP endpoints, ordered by file and line, at most 5. */
    endpoints: z.array(
      z.object({
        method: z.string(),
        route: z.string(),
        path: z.string(),
        line: z.number().int(),
      }),
    ),
  }),
  scan: z.object({
    truncatedBy: z.string().nullable(),
    omittedByReason: z.record(z.string(), z.number().int()),
  }),
});
export type OverviewResponse = z.infer<typeof OverviewResponseSchema>;

// --- Files ----------------------------------------------------------------------------

export const FileEntrySchema = z.object({
  path: z.string(),
  language: z.string().nullable(),
  kind: FileKindSchema,
  role: FileRoleSchema,
  sizeBytes: z.number().int(),
  lineCount: z.number().int(),
  textRetained: z.boolean(),
  textOmittedReason: z.string().nullable(),
  parser: z.string().nullable(),
  parseStatus: z.string().nullable(),
});
export type FileEntry = z.infer<typeof FileEntrySchema>;

export const OmittedFileSchema = z.object({
  path: z.string(),
  reason: z.string(),
  sizeBytes: z.number().int().nullable(),
});

export const FilesResponseSchema = z.object({
  files: z.array(FileEntrySchema),
  omitted: z.array(OmittedFileSchema),
});
export type FilesResponse = z.infer<typeof FilesResponseSchema>;

export const FileContentQuerySchema = z.object({ path: RepoPathSchema });

export const FileContentResponseSchema = z.object({
  path: z.string(),
  language: z.string().nullable(),
  kind: FileKindSchema,
  sizeBytes: z.number().int(),
  lineCount: z.number().int(),
  text: z.string(),
  /** full: the retained file; preview: only the first PREVIEW_BYTES were kept. */
  source: z.enum(['full', 'preview']),
  /** True when the text shown is shorter than the file (size cap or preview). */
  truncated: z.boolean(),
  maxBytes: z.number().int(),
  textOmittedReason: z.string().nullable(),
});
export type FileContentResponse = z.infer<typeof FileContentResponseSchema>;

// --- Dependencies -----------------------------------------------------------------------

export const ImportClassificationSchema = z.enum([
  'internal',
  'third_party',
  'standard_library',
  'unknown',
]);

export const DependenciesResponseSchema = z.object({
  note: Note,
  totals: z.record(z.string(), z.number().int()),
  declared: z.array(
    z.object({
      manifest: z.string(),
      ecosystem: z.string(),
      packageName: z.string().nullable(),
      error: z.string().nullable(),
      dependencies: z.array(
        z.object({ name: z.string(), version: z.string().nullable(), scope: z.string() }),
      ),
    }),
  ),
  external: z.array(
    z.object({
      packageName: z.string(),
      classification: ImportClassificationSchema,
      importCount: z.number().int(),
      fileCount: z.number().int(),
      sampleFiles: z.array(z.string()),
    }),
  ),
  internal: z.object({
    imports: z.number().int(),
    edges: z.number().int(),
    filesWithImports: z.number().int(),
  }),
  /** Internal imports (source file:line -> resolved target), ordered by source file and line. */
  internalImports: z.array(
    z.object({
      path: z.string(),
      line: z.number().int(),
      specifier: z.string(),
      target: z.string(),
      typeOnly: z.boolean(),
    }),
  ),
  internalImportsTruncated: z.boolean(),
  unknown: z.array(
    z.object({
      path: z.string(),
      line: z.number().int(),
      specifier: z.string(),
      reason: z.string().nullable(),
    }),
  ),
  unknownTruncated: z.boolean(),
});
export type DependenciesResponse = z.infer<typeof DependenciesResponseSchema>;

// --- Graph ------------------------------------------------------------------------------------

export const GraphQuerySchema = z.object({
  /** Only files under this directory (forward slashes, no trailing slash needed). */
  directory: z.string().max(1024).optional(),
  language: z.string().max(100).optional(),
  /** Only files with this role (app, test, example, docs, config, other). */
  role: FileRoleSchema.optional(),
  minFanIn: z.coerce.number().int().min(0).optional(),
  /** Keep only this file and its neighbours within `depth` import steps (both directions). */
  focus: RepoPathSchema.optional(),
  depth: z.coerce.number().int().min(1).max(10).default(1),
  maxNodes: z.coerce.number().int().min(1).optional(),
  maxEdges: z.coerce.number().int().min(1).optional(),
});

export const GraphNodeSchema = z.object({
  id: z.string(),
  path: z.string(),
  language: z.string().nullable(),
  kind: FileKindSchema,
  role: FileRoleSchema,
  directory: z.string(),
  group: z.string(),
  layer: z.string().nullable(),
  fanIn: z.number().int(),
  fanOut: z.number().int(),
  cycleId: z.number().int().nullable(),
  isEntry: z.boolean(),
  entryReasons: z.array(z.string()),
});
export type GraphNode = z.infer<typeof GraphNodeSchema>;

export const GraphEdgeSchema = z.object({
  source: z.string(),
  target: z.string(),
  /** How many import statements in `source` point at `target`. */
  importCount: z.number().int(),
  /** First import line in `source`. */
  line: z.number().int(),
  /** Every import behind this edge is type-only (TS `import type`, Python `if TYPE_CHECKING:`). Excluded from cycles. */
  typeOnly: z.boolean(),
});
export type GraphEdge = z.infer<typeof GraphEdgeSchema>;

export const CycleSchema = z.object({
  id: z.number().int(),
  size: z.number().int(),
  files: z.array(z.string()),
});

export const GraphResponseSchema = z.object({
  note: Note,
  nodes: z.array(GraphNodeSchema),
  edges: z.array(GraphEdgeSchema),
  cycles: z.array(CycleSchema),
  totals: z.object({ nodes: z.number().int(), edges: z.number().int() }),
  /** Nodes/edges matching the filters, before the caps were applied. */
  matched: z.object({ nodes: z.number().int(), edges: z.number().int() }),
  truncated: z.boolean(),
  limits: z.object({ maxNodes: z.number().int(), maxEdges: z.number().int() }),
});
export type GraphResponse = z.infer<typeof GraphResponseSchema>;

// --- Impact -------------------------------------------------------------------------------------

export const ImpactQuerySchema = z.object({
  path: RepoPathSchema,
  maxDepth: z.coerce.number().int().min(1).max(10).default(3),
});

export const ImpactResponseSchema = z.object({
  note: Note,
  target: z.string(),
  maxDepth: z.number().int(),
  affected: z.array(
    z.object({
      path: z.string(),
      distance: z.number().int(),
      /** Import path from the affected file to the target: [affected, ..., target]. */
      chain: z.array(z.string()),
    }),
  ),
  /** True when files exist beyond maxDepth (more would be affected with a larger depth). */
  moreBeyondMaxDepth: z.boolean(),
});
export type ImpactResponse = z.infer<typeof ImpactResponseSchema>;

// --- Architecture ------------------------------------------------------------------------------

export const ArchitectureResponseSchema = z.object({
  note: Note,
  layers: z.array(
    z.object({
      layer: z.string(),
      fileCount: z.number().int(),
      files: z.array(z.string()),
      evidence: z.array(z.string()),
    }),
  ),
  groups: z.array(
    z.object({
      group: z.string(),
      fileCount: z.number().int(),
      languages: z.array(z.string()),
      internalEdges: z.number().int(),
      outgoing: z.array(z.object({ group: z.string(), edges: z.number().int() })),
    }),
  ),
  technologies: z.array(TechnologySignalSchema),
  entryPoints: z.array(EntryPointSchema),
});
export type ArchitectureResponse = z.infer<typeof ArchitectureResponseSchema>;

// --- Endpoints -----------------------------------------------------------------------------------

export const EndpointsResponseSchema = z.object({
  note: Note,
  endpoints: z.array(
    z.object({
      method: z.string(),
      route: z.string(),
      path: z.string(),
      line: z.number().int(),
      framework: z.string(),
      handler: z.string().nullable(),
    }),
  ),
});
export type EndpointsResponse = z.infer<typeof EndpointsResponseSchema>;

// --- Search ----------------------------------------------------------------------------------------

export const SearchQuerySchema = z.object({
  q: z.string().min(1).max(200),
  mode: z.enum(['all', 'path', 'content']).default('all'),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const SearchResponseSchema = z.object({
  query: z.string(),
  pathMatches: z.array(
    z.object({ path: z.string(), language: z.string().nullable(), role: FileRoleSchema }),
  ),
  contentMatches: z.array(
    z.object({
      path: z.string(),
      language: z.string().nullable(),
      role: FileRoleSchema,
      score: z.number(),
      lines: z.array(
        z.object({
          line: z.number().int(),
          text: z.string(),
          /** [start, end) character offsets of matches within `text`. */
          ranges: z.array(z.tuple([z.number().int(), z.number().int()])),
        }),
      ),
    }),
  ),
  /** Explains empty results, e.g. a query too short for substring search. */
  message: z.string().nullable(),
});
export type SearchResponse = z.infer<typeof SearchResponseSchema>;
