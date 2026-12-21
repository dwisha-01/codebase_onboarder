import { createRequire } from 'node:module';
import { Language, Parser, type Node } from 'web-tree-sitter';

export type TreeSitterLanguage = 'python' | 'java' | 'go';
export type { Node };

const require = createRequire(import.meta.url);

/**
 * Pinned together in apps/api/package.json: web-tree-sitter 0.27.3 with tree-sitter-python 0.25.0,
 * tree-sitter-java 0.23.5 and tree-sitter-go 0.25.0. A test loads every grammar.
 */
export function grammarPath(language: TreeSitterLanguage): string {
  return require.resolve(`tree-sitter-${language}/tree-sitter-${language}.wasm`);
}

let runtime: Promise<void> | null = null;
const languages = new Map<TreeSitterLanguage, Promise<Language>>();

export function initTreeSitter(): Promise<void> {
  runtime ??= Parser.init({
    // Resolve the runtime .wasm explicitly so it is found regardless of the working directory.
    locateFile: () => require.resolve('web-tree-sitter/web-tree-sitter.wasm'),
  });
  return runtime;
}

export async function loadGrammar(language: TreeSitterLanguage): Promise<Language> {
  await initTreeSitter();
  let loaded = languages.get(language);
  if (!loaded) {
    loaded = Language.load(grammarPath(language));
    languages.set(language, loaded);
    loaded.catch(() => languages.delete(language));
  }
  return loaded;
}

/**
 * Parses `text` and passes the root node to `use`. The tree and parser are WebAssembly objects that
 * are not garbage-collected, so they are always deleted afterwards.
 */
export async function withTree<T>(
  language: TreeSitterLanguage,
  text: string,
  use: (root: Node) => T,
): Promise<T> {
  const grammar = await loadGrammar(language);
  const parser = new Parser();
  try {
    parser.setLanguage(grammar);
    const tree = parser.parse(text);
    if (!tree) throw new Error(`tree-sitter could not parse the ${language} file`);
    try {
      return use(tree.rootNode);
    } finally {
      tree.delete();
    }
  } finally {
    parser.delete();
  }
}

export const line = (node: Node): number => node.startPosition.row + 1;
export const endLine = (node: Node): number => node.endPosition.row + 1;

export function namedChildren(node: Node): Node[] {
  return node.namedChildren.filter((child): child is Node => child !== null);
}

/** Depth-first walk; return false from `visit` to skip a node's children. */
export function walk(node: Node, visit: (node: Node) => boolean | void): void {
  if (visit(node) === false) return;
  for (const child of namedChildren(node)) walk(child, visit);
}

export function ancestor(node: Node, types: string[]): Node | null {
  let current = node.parent;
  while (current) {
    if (types.includes(current.type)) return current;
    current = current.parent;
  }
  return null;
}
