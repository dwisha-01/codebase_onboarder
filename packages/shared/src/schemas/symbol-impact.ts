import { z } from 'zod';
import { FileRoleSchema } from '../roles.js';
import { RepoPathSchema } from './read.js';

/** Carried by every symbol-impact response and shown with every symbol-impact view. */
export const STATIC_REFERENCES_NOTE = 'Detected static references, not runtime behavior.' as const;

/** What static symbol references cannot see; listed in the UI next to every result. */
export const SYMBOL_IMPACT_BLIND_SPOTS = [
  'Dynamic imports and requires with computed paths, such as import(name) or require(variable).',
  'Reflection and lookups by name, such as getattr, Class.forName, obj[name]() or dependency-injection containers.',
  'String-based calls: event names, route strings, message topics, templates and configuration files that name the symbol.',
  'Values passed around after import (callbacks, objects holding the function): only the place that imports the name is followed.',
  'Code generated at build time, files that were omitted from the analysis, and other repositories that use this one as a package.',
] as const;

export const SymbolImpactQuerySchema = z.object({
  path: RepoPathSchema,
  symbol: z.string().trim().min(1).max(300),
  maxDepth: z.coerce.number().int().min(1).max(10).default(3),
});
export type SymbolImpactQuery = z.infer<typeof SymbolImpactQuerySchema>;

/** One symbol, or the top level of a file when `symbol` is null. */
export const SymbolRefSchema = z.object({
  path: z.string(),
  symbol: z.string().nullable(),
});

export const SymbolReferenceSchema = z.object({
  path: z.string(),
  line: z.number().int(),
  /** Name as written in the referencing file (an import alias, or the declared name in the same file). */
  localName: z.string(),
  /** Member used through a namespace import, e.g. `utils.foo`. */
  member: z.string().nullable(),
  /** Top-level symbol of the referencing file that contains this line; null = top level of the file. */
  enclosingSymbol: z.string().nullable(),
  sameFile: z.boolean(),
  role: FileRoleSchema,
});
export type SymbolReference = z.infer<typeof SymbolReferenceSchema>;

export const SymbolDependentSchema = z.object({
  /** `path#symbol`, or `path#` for a use at the top level of a file. */
  id: z.string(),
  path: z.string(),
  symbol: z.string().nullable(),
  kind: z.string().nullable(),
  /** 1 = uses the selected symbol directly; 2+ = uses a dependent. */
  distance: z.number().int(),
  /** The reference that makes it a dependent (in its own file). */
  via: z.object({ line: z.number().int(), localName: z.string() }),
  /** Path from this dependent to the selected symbol: [this, ..., selected]. */
  chain: z.array(SymbolRefSchema),
  role: FileRoleSchema,
  isEntryFile: z.boolean(),
  /** A top-level use runs when the file is loaded; its own dependents are not followed. */
  topLevel: z.boolean(),
});
export type SymbolDependent = z.infer<typeof SymbolDependentSchema>;

export const SymbolImpactEndpointSchema = z.object({
  method: z.string(),
  route: z.string(),
  path: z.string(),
  line: z.number().int(),
  handler: z.string().nullable(),
  /** True when the selected symbol itself is the handler; false when a dependent is. */
  direct: z.boolean(),
});

export const SymbolImpactResponseSchema = z.object({
  note: z.literal(STATIC_REFERENCES_NOTE),
  /** `symbol`: references were followed. `file_only`: this language has only lexical parsing. */
  support: z.enum(['symbol', 'file_only']),
  /** Set when support is file_only: what to use instead. */
  unsupportedReason: z.string().nullable(),
  target: z.object({
    path: z.string(),
    symbol: z.string(),
    kind: z.string(),
    startLine: z.number().int(),
    endLine: z.number().int(),
    exported: z.boolean(),
    language: z.string().nullable(),
    parser: z.string().nullable(),
  }),
  maxDepth: z.number().int(),
  references: z.array(SymbolReferenceSchema),
  /** Files that re-export the symbol without using it (barrels); uses through them are included. */
  reexportedBy: z.array(z.object({ path: z.string(), line: z.number().int() })),
  dependents: z.array(SymbolDependentSchema),
  /** Every detected use between the symbol and its dependents, cycles included. */
  edges: z.array(z.object({ source: z.string(), target: z.string(), line: z.number().int() })),
  /** True when dependents exist beyond maxDepth. */
  moreBeyondMaxDepth: z.boolean(),
  /** True when the dependent list hit the server cap. */
  truncated: z.boolean(),
  /** Null when support is file_only. */
  safety: z
    .object({
      level: z.enum(['low', 'medium', 'high']),
      dependentFiles: z.number().int(),
      directDependents: z.number().int(),
      transitiveDependents: z.number().int(),
      testFiles: z.array(z.string()),
      isEntryFile: z.boolean(),
      entryReasons: z.array(z.string()),
      endpoints: z.array(SymbolImpactEndpointSchema),
      summary: z.string(),
    })
    .nullable(),
  blindSpots: z.array(z.string()),
});
export type SymbolImpactResponse = z.infer<typeof SymbolImpactResponseSchema>;
