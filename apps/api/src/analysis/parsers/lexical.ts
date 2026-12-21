import { emptyParsedFile, type ImportKind, type ParsedFile, type SymbolKind } from '../types.js';

/**
 * Line-based fallback for languages without a real parser. It finds imports and top-level-ish
 * declarations with anchored patterns, skipping comment lines. It does not record identifier
 * references or endpoints: without a syntax tree it cannot tell code from strings reliably.
 */

interface ImportRule {
  pattern: RegExp;
  kind?: ImportKind;
  /** Rewrites the captured specifier (e.g. mark require_relative paths as relative). */
  transform?: (specifier: string) => string;
}
interface SymbolRule {
  pattern: RegExp;
  kind: SymbolKind;
}
interface LexicalLanguage {
  comment: RegExp;
  braces: boolean;
  imports: ImportRule[];
  symbols: SymbolRule[];
  exported?: (name: string, line: string) => boolean;
}

const C_COMMENT = /^\s*(\/\/|\/\*|\*)/;
const HASH_COMMENT = /^\s*#/;

const LANGUAGES: Record<string, LexicalLanguage> = {
  C: {
    comment: C_COMMENT,
    braces: true,
    imports: [{ pattern: /^\s*#\s*include\s*[<"]([^>"]+)[>"]/ }],
    symbols: [{ pattern: /^\s*(?:typedef\s+)?struct\s+([A-Za-z_]\w*)\s*\{/, kind: 'struct' }],
  },
  'C++': {
    comment: C_COMMENT,
    braces: true,
    imports: [{ pattern: /^\s*#\s*include\s*[<"]([^>"]+)[>"]/ }],
    symbols: [
      { pattern: /^\s*(?:template\s*<[^>]*>\s*)?class\s+([A-Za-z_]\w*)[^;]*$/, kind: 'class' },
      { pattern: /^\s*struct\s+([A-Za-z_]\w*)[^;]*$/, kind: 'struct' },
    ],
  },
  'C#': {
    comment: C_COMMENT,
    braces: true,
    imports: [{ pattern: /^\s*using\s+(?:static\s+)?([A-Za-z_][\w.]*)\s*;/ }],
    symbols: [
      { pattern: /^\s*(?:[a-z]+\s+)*class\s+([A-Za-z_]\w*)/, kind: 'class' },
      { pattern: /^\s*(?:[a-z]+\s+)*interface\s+([A-Za-z_]\w*)/, kind: 'interface' },
      { pattern: /^\s*(?:[a-z]+\s+)*struct\s+([A-Za-z_]\w*)/, kind: 'struct' },
      { pattern: /^\s*(?:[a-z]+\s+)*enum\s+([A-Za-z_]\w*)/, kind: 'enum' },
    ],
    exported: (_name, line) => /\bpublic\b/.test(line),
  },
  Kotlin: {
    comment: C_COMMENT,
    braces: true,
    imports: [{ pattern: /^\s*import\s+([A-Za-z_][\w.]*(?:\.\*)?)/ }],
    symbols: [
      {
        pattern: /^\s*(?:[a-z]+\s+)*fun\s+(?:<[^>]+>\s*)?(?:[\w.]+\.)?([A-Za-z_]\w*)\s*\(/,
        kind: 'function',
      },
      { pattern: /^\s*(?:[a-z]+\s+)*(?:class|object)\s+([A-Za-z_]\w*)/, kind: 'class' },
      { pattern: /^\s*(?:[a-z]+\s+)*interface\s+([A-Za-z_]\w*)/, kind: 'interface' },
    ],
    exported: (_name, line) => !/\b(private|internal)\b/.test(line),
  },
  Scala: {
    comment: C_COMMENT,
    braces: true,
    imports: [{ pattern: /^\s*import\s+([A-Za-z_][\w.]*)/ }],
    symbols: [
      { pattern: /^\s*(?:[a-z]+\s+)*def\s+([A-Za-z_]\w*)/, kind: 'function' },
      { pattern: /^\s*(?:[a-z]+\s+)*(?:class|object)\s+([A-Za-z_]\w*)/, kind: 'class' },
      { pattern: /^\s*(?:[a-z]+\s+)*trait\s+([A-Za-z_]\w*)/, kind: 'interface' },
    ],
  },
  Swift: {
    comment: C_COMMENT,
    braces: true,
    imports: [{ pattern: /^\s*import\s+([A-Za-z_]\w*)/ }],
    symbols: [
      { pattern: /^\s*(?:[a-z]+\s+)*func\s+([A-Za-z_]\w*)/, kind: 'function' },
      { pattern: /^\s*(?:[a-z]+\s+)*(?:class|actor)\s+([A-Za-z_]\w*)/, kind: 'class' },
      { pattern: /^\s*(?:[a-z]+\s+)*struct\s+([A-Za-z_]\w*)/, kind: 'struct' },
      { pattern: /^\s*(?:[a-z]+\s+)*protocol\s+([A-Za-z_]\w*)/, kind: 'interface' },
      { pattern: /^\s*(?:[a-z]+\s+)*enum\s+([A-Za-z_]\w*)/, kind: 'enum' },
    ],
    exported: (_name, line) => !/\b(private|fileprivate)\b/.test(line),
  },
  Rust: {
    comment: C_COMMENT,
    braces: true,
    imports: [
      { pattern: /^\s*(?:pub\s+)?use\s+([A-Za-z_][\w:]*)/ },
      { pattern: /^\s*(?:pub\s+)?mod\s+([A-Za-z_]\w*)\s*;/ },
    ],
    symbols: [
      {
        pattern:
          /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:const\s+)?(?:unsafe\s+)?fn\s+([A-Za-z_]\w*)/,
        kind: 'function',
      },
      { pattern: /^\s*(?:pub(?:\([^)]*\))?\s+)?struct\s+([A-Za-z_]\w*)/, kind: 'struct' },
      { pattern: /^\s*(?:pub(?:\([^)]*\))?\s+)?enum\s+([A-Za-z_]\w*)/, kind: 'enum' },
      { pattern: /^\s*(?:pub(?:\([^)]*\))?\s+)?trait\s+([A-Za-z_]\w*)/, kind: 'interface' },
    ],
    exported: (_name, line) => /^\s*pub\b/.test(line),
  },
  PHP: {
    comment: /^\s*(\/\/|\/\*|\*|#)/,
    braces: true,
    imports: [
      { pattern: /^\s*use\s+([A-Za-z_\\][\w\\]*)/ },
      { pattern: /^\s*(?:require|include)(?:_once)?\s*\(?\s*['"]([^'"]+)['"]/, kind: 'require' },
    ],
    symbols: [
      { pattern: /^\s*(?:abstract\s+|final\s+)?class\s+([A-Za-z_]\w*)/, kind: 'class' },
      { pattern: /^\s*interface\s+([A-Za-z_]\w*)/, kind: 'interface' },
      {
        pattern: /^\s*(?:(?:public|private|protected|static)\s+)*function\s+([A-Za-z_]\w*)/,
        kind: 'function',
      },
    ],
  },
  Ruby: {
    comment: HASH_COMMENT,
    braces: false,
    imports: [
      { pattern: /^\s*require\s+['"]([^'"]+)['"]/, kind: 'require' },
      {
        pattern: /^\s*require_relative\s+['"]([^'"]+)['"]/,
        kind: 'require',
        transform: (specifier) => (specifier.startsWith('.') ? specifier : `./${specifier}`),
      },
    ],
    symbols: [
      { pattern: /^\s*def\s+(?:self\.)?([A-Za-z_]\w*[?!=]?)/, kind: 'function' },
      { pattern: /^\s*class\s+([A-Z]\w*)/, kind: 'class' },
      { pattern: /^\s*module\s+([A-Z]\w*)/, kind: 'module' },
    ],
  },
  Dart: {
    comment: C_COMMENT,
    braces: true,
    imports: [{ pattern: /^\s*(?:import|export)\s+['"]([^'"]+)['"]/ }],
    symbols: [{ pattern: /^\s*(?:abstract\s+)?class\s+([A-Za-z_]\w*)/, kind: 'class' }],
    exported: (name) => !name.startsWith('_'),
  },
  Lua: {
    comment: /^\s*--/,
    braces: false,
    imports: [{ pattern: /\brequire\s*\(?\s*['"]([^'"]+)['"]/, kind: 'require' }],
    symbols: [{ pattern: /^\s*(?:local\s+)?function\s+([A-Za-z_][\w.:]*)/, kind: 'function' }],
  },
  Shell: {
    comment: HASH_COMMENT,
    braces: true,
    imports: [{ pattern: /^\s*(?:source|\.)\s+['"]?([^\s'"]+)/ }],
    symbols: [{ pattern: /^\s*(?:function\s+)?([A-Za-z_][\w-]*)\s*\(\)\s*\{?/, kind: 'function' }],
  },
};

export function hasLexicalSupport(language: string | null): boolean {
  return !!language && language in LANGUAGES;
}

/** Line where the brace block opened on `startIndex` closes, or the start line if there is none. */
function braceEnd(lines: string[], startIndex: number): number {
  let depth = 0;
  let opened = false;
  for (let i = startIndex; i < lines.length && i < startIndex + 5000; i++) {
    for (const ch of lines[i]!.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""')) {
      if (ch === '{') {
        depth++;
        opened = true;
      } else if (ch === '}') {
        depth--;
        if (opened && depth === 0) return i + 1;
      }
    }
    if (!opened && i > startIndex + 2) break;
  }
  return startIndex + 1;
}

export function parseLexical(text: string, language: string | null): ParsedFile {
  const result = emptyParsedFile('lexical');
  const rules = language ? LANGUAGES[language] : undefined;
  if (!rules) return result;
  const lines = text.split(/\r?\n/);
  let inBlockComment = false;

  lines.forEach((raw, index) => {
    const lineText = raw;
    if (rules.braces) {
      if (inBlockComment) {
        if (lineText.includes('*/')) inBlockComment = false;
        return;
      }
      if (/^\s*\/\*/.test(lineText) && !lineText.includes('*/')) {
        inBlockComment = true;
        return;
      }
    }
    if (rules.comment.test(lineText)) return;

    for (const rule of rules.imports) {
      const match = rule.pattern.exec(lineText);
      if (match) {
        const specifier = rule.transform ? rule.transform(match[1]!) : match[1]!;
        result.imports.push({
          specifier,
          line: index + 1,
          kind: rule.kind ?? 'static',
          bindings: [],
        });
        return;
      }
    }
    for (const rule of rules.symbols) {
      const match = rule.pattern.exec(lineText);
      if (match) {
        const name = match[1]!;
        result.symbols.push({
          name,
          kind: rule.kind,
          startLine: index + 1,
          endLine: rules.braces ? braceEnd(lines, index) : index + 1,
          exported: rules.exported ? rules.exported(name, lineText) : true,
          parent: null,
        });
        return;
      }
    }
  });
  return result;
}
