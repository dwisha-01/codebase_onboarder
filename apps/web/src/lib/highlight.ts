import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import csharp from 'highlight.js/lib/languages/csharp';
import css from 'highlight.js/lib/languages/css';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import go from 'highlight.js/lib/languages/go';
import ini from 'highlight.js/lib/languages/ini';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import kotlin from 'highlight.js/lib/languages/kotlin';
import makefile from 'highlight.js/lib/languages/makefile';
import markdown from 'highlight.js/lib/languages/markdown';
import php from 'highlight.js/lib/languages/php';
import python from 'highlight.js/lib/languages/python';
import ruby from 'highlight.js/lib/languages/ruby';
import rust from 'highlight.js/lib/languages/rust';
import scss from 'highlight.js/lib/languages/scss';
import sql from 'highlight.js/lib/languages/sql';
import swift from 'highlight.js/lib/languages/swift';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';

const REGISTERED: Record<string, Parameters<typeof hljs.registerLanguage>[1]> = {
  bash,
  c,
  cpp,
  csharp,
  css,
  dockerfile,
  go,
  ini,
  java,
  javascript,
  json,
  kotlin,
  makefile,
  markdown,
  php,
  python,
  ruby,
  rust,
  scss,
  sql,
  swift,
  typescript,
  xml,
  yaml,
};
for (const [name, language] of Object.entries(REGISTERED)) hljs.registerLanguage(name, language);

/** Our language names (from the scanner) -> highlight.js names. */
const LANGUAGE_MAP: Record<string, string> = {
  TypeScript: 'typescript',
  JavaScript: 'javascript',
  Vue: 'xml',
  Svelte: 'xml',
  Python: 'python',
  Java: 'java',
  Go: 'go',
  Rust: 'rust',
  C: 'c',
  'C++': 'cpp',
  'C#': 'csharp',
  Kotlin: 'kotlin',
  Swift: 'swift',
  Ruby: 'ruby',
  PHP: 'php',
  Shell: 'bash',
  SQL: 'sql',
  HTML: 'xml',
  XML: 'xml',
  CSS: 'css',
  SCSS: 'scss',
  JSON: 'json',
  YAML: 'yaml',
  TOML: 'ini',
  INI: 'ini',
  Markdown: 'markdown',
  Dockerfile: 'dockerfile',
  Makefile: 'makefile',
};

/** Above these sizes, text is shown without highlighting so the browser stays responsive. */
export const MAX_HIGHLIGHT_CHARS = 300_000;
export const MAX_HIGHLIGHT_LINES = 8_000;

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Splits highlight.js HTML into one HTML string per line. Spans that cross a newline are closed at
 * the end of the line and reopened at the start of the next, so each line is valid HTML.
 */
export function splitHighlightedLines(html: string): string[] {
  const lines: string[] = [];
  const open: string[] = [];
  let current = '';
  for (const token of html.split(/(<span[^>]*>|<\/span>|\n)/)) {
    if (!token) continue;
    if (token === '\n') {
      lines.push(current + '</span>'.repeat(open.length));
      current = open.join('');
    } else if (token.startsWith('<span')) {
      open.push(token);
      current += token;
    } else if (token === '</span>') {
      open.pop();
      current += token;
    } else {
      current += token;
    }
  }
  lines.push(current + '</span>'.repeat(open.length));
  return lines;
}

/** HTML for each line of `text` (escaped; highlighted when the language is known and the file is small enough). */
export function highlightLines(
  text: string,
  language: string | null,
): { lines: string[]; highlighted: boolean } {
  const name = language ? LANGUAGE_MAP[language] : undefined;
  const lineCount = text.split('\n').length;
  if (!name || text.length > MAX_HIGHLIGHT_CHARS || lineCount > MAX_HIGHLIGHT_LINES) {
    return { lines: text.split('\n').map(escapeHtml), highlighted: false };
  }
  try {
    return {
      lines: splitHighlightedLines(
        hljs.highlight(text, { language: name, ignoreIllegals: true }).value,
      ),
      highlighted: true,
    };
  } catch {
    return { lines: text.split('\n').map(escapeHtml), highlighted: false };
  }
}
