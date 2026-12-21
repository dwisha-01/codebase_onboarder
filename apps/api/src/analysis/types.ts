/** What a parser extracts from one file. All line numbers are 1-based. */

export type SymbolKind =
  | 'function'
  | 'class'
  | 'method'
  | 'interface'
  | 'type'
  | 'enum'
  | 'variable'
  | 'struct'
  | 'module';

export interface SymbolDecl {
  name: string;
  kind: SymbolKind;
  startLine: number;
  endLine: number;
  exported: boolean;
  /** Enclosing class/struct for methods. */
  parent: string | null;
}

export type ImportKind = 'static' | 'side_effect' | 'dynamic' | 'require' | 'reexport';

export type BindingKind = 'named' | 'default' | 'namespace';

/**
 * One name an import (or re-export) introduces.
 * `import { foo as bar } from './b'` -> { local: 'bar', imported: 'foo', kind: 'named' }
 * `import b from './b'`             -> { local: 'b', imported: 'default', kind: 'default' }
 * `import * as b from './b'`        -> { local: 'b', imported: '*', kind: 'namespace' }
 * For re-exports, `local` is the name exported from this file.
 */
export interface ImportBinding {
  local: string;
  imported: string;
  kind: BindingKind;
}

export interface ImportDecl {
  specifier: string;
  line: number;
  kind: ImportKind;
  bindings: ImportBinding[];
  /** Only used for type checking (`import type`, Python `if TYPE_CHECKING:`); never loaded at run time. */
  typeOnly?: boolean;
}

/** A use of an imported or top-level declared name, found in the syntax tree (never in strings/comments). */
export interface IdentifierRef {
  name: string;
  /** For `ns.member` on a namespace/module/package import: the member name. */
  member: string | null;
  line: number;
  binding: 'import' | 'local';
}

export interface DetectedEndpoint {
  method: string;
  path: string;
  line: number;
  framework: string;
  /** Handler name when it is a plain identifier or a decorated function/method. */
  handler: string | null;
}

export type ParserName = 'typescript' | 'tree-sitter' | 'lexical';

export interface ParsedFile {
  parser: ParserName;
  symbols: SymbolDecl[];
  imports: ImportDecl[];
  references: IdentifierRef[];
  endpoints: DetectedEndpoint[];
  /**
   * Local names exported under another name, without a module specifier:
   * `export { foo as bar }` -> { exported: 'bar', local: 'foo' }; `export default App` -> { exported: 'default', local: 'App' }.
   */
  exportAliases: { exported: string; local: string }[];
  /** Language-level package (Java `package`, Go `package`), if declared. */
  packageName: string | null;
  /** True when the parser recovered from syntax errors (results may be partial). */
  hasSyntaxErrors: boolean;
}

export function emptyParsedFile(parser: ParserName): ParsedFile {
  return {
    parser,
    symbols: [],
    imports: [],
    references: [],
    endpoints: [],
    exportAliases: [],
    packageName: null,
    hasSyntaxErrors: false,
  };
}

/** HTTP verbs recognized on router objects. */
export const HTTP_METHODS = new Set([
  'get',
  'post',
  'put',
  'patch',
  'delete',
  'head',
  'options',
  'all',
]);

/**
 * Receivers whose method calls count as route registrations: app, server, fastify, router, and
 * identifiers ending in "Router" (e.g. userRouter). Anything else (headers.get, map.get, cache.post)
 * is ignored, which keeps endpoint detection strict.
 */
export const ROUTER_RECEIVER = /^(app|server|fastify|router|[a-z][A-Za-z0-9]*Router)$/;
