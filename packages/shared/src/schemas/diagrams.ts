import { z } from 'zod';
import { FileRoleSchema } from '../roles.js';
import { RepoPathSchema, STATIC_RELATIONSHIPS_NOTE } from './read.js';

const Note = z.literal(STATIC_RELATIONSHIPS_NOTE);

/** Shown with every execution-flow view: import order is not call order. */
export const EXECUTION_FLOW_NOTE =
  'Static import relationships. This does not establish runtime order or prove a function calls another.';

// --- Execution flow ------------------------------------------------------------------------------

export const FlowQuerySchema = z.object({
  /** Entry file to start from (any file in the graph; the UI offers detected entry points). */
  entry: RepoPathSchema,
  depth: z.coerce.number().int().min(1).max(8).default(3),
  maxNodes: z.coerce.number().int().min(1).max(500).default(200),
});
export type FlowQuery = z.infer<typeof FlowQuerySchema>;

export const FlowNodeSchema = z.object({
  path: z.string(),
  /** Import steps from the entry (0 for the entry itself). */
  depth: z.number().int().nonnegative(),
  language: z.string().nullable(),
  role: FileRoleSchema,
  fanOut: z.number().int(),
  isEntry: z.boolean(),
  /** Imports beyond the depth limit or node cap that were not followed. */
  unexplored: z.number().int().nonnegative(),
});
export type FlowNode = z.infer<typeof FlowNodeSchema>;

export const FlowEdgeSchema = z.object({
  source: z.string(),
  target: z.string(),
  line: z.number().int(),
  importCount: z.number().int(),
  typeOnly: z.boolean(),
  /** tree: first time the target is reached; cross: reached again by another path; back: points to a file already on the path (a cycle). */
  kind: z.enum(['tree', 'cross', 'back']),
});
export type FlowEdge = z.infer<typeof FlowEdgeSchema>;

export const FlowResponseSchema = z.object({
  note: Note,
  flowNote: z.literal(EXECUTION_FLOW_NOTE),
  entry: z.string(),
  depth: z.number().int(),
  entryPoints: z.array(z.object({ path: z.string(), reasons: z.array(z.string()) })),
  nodes: z.array(FlowNodeSchema),
  edges: z.array(FlowEdgeSchema),
  /** Some imports were not followed (depth limit or node cap). */
  truncated: z.boolean(),
});
export type FlowResponse = z.infer<typeof FlowResponseSchema>;

// --- Module map -----------------------------------------------------------------------------------

export const ModulesQuerySchema = z.object({
  /** How many directory levels define a module: 1 = top-level folders, 2 = one level deeper, ... */
  level: z.coerce.number().int().min(1).max(4).default(1),
  role: FileRoleSchema.optional(),
  maxImportsPerEdge: z.coerce.number().int().min(1).max(500).default(50),
});
export type ModulesQuery = z.infer<typeof ModulesQuerySchema>;

export const ModuleGroupSchema = z.object({
  /** Directory path of the module, or "(root)" for files at the top level. */
  id: z.string(),
  fileCount: z.number().int(),
  files: z.array(
    z.object({
      path: z.string(),
      language: z.string().nullable(),
      fanIn: z.number().int(),
      fanOut: z.number().int(),
    }),
  ),
  filesTruncated: z.boolean(),
  /** File-to-file imports that stay inside the module. */
  internalEdges: z.number().int(),
  languages: z.array(z.string()),
});
export type ModuleGroup = z.infer<typeof ModuleGroupSchema>;

export const ModuleEdgeSchema = z.object({
  source: z.string(),
  target: z.string(),
  /** File-to-file import edges aggregated into this module edge. */
  count: z.number().int(),
  imports: z.array(
    z.object({
      source: z.string(),
      target: z.string(),
      line: z.number().int(),
      typeOnly: z.boolean(),
    }),
  ),
  importsTruncated: z.boolean(),
});
export type ModuleEdge = z.infer<typeof ModuleEdgeSchema>;

export const ModulesResponseSchema = z.object({
  note: Note,
  level: z.number().int(),
  groups: z.array(ModuleGroupSchema),
  edges: z.array(ModuleEdgeSchema),
  totals: z.object({ files: z.number().int(), edges: z.number().int() }),
});
export type ModulesResponse = z.infer<typeof ModulesResponseSchema>;

// --- File symbols ---------------------------------------------------------------------------------

export const FileSymbolsQuerySchema = z.object({ path: RepoPathSchema });

export const FileSymbolsResponseSchema = z.object({
  path: z.string(),
  language: z.string().nullable(),
  /** typescript, tree-sitter or lexical; null when the file was not parsed. */
  parser: z.string().nullable(),
  /** False for lexical-only and unparsed files: only file-level impact is available. */
  symbolImpact: z.boolean(),
  symbols: z.array(
    z.object({
      name: z.string(),
      kind: z.string(),
      startLine: z.number().int(),
      endLine: z.number().int(),
      exported: z.boolean(),
      parent: z.string().nullable(),
    }),
  ),
});
export type FileSymbolsResponse = z.infer<typeof FileSymbolsResponseSchema>;

// --- Report -----------------------------------------------------------------------------------------

export const ReportResponseSchema = z.object({
  /** Suggested download name, e.g. "expressjs-express-report.md". */
  filename: z.string(),
  markdown: z.string(),
  generatedAt: z.string(),
});
export type ReportResponse = z.infer<typeof ReportResponseSchema>;
