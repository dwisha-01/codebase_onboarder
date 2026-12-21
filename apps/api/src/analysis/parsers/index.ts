import { emptyParsedFile, type ParsedFile } from '../types.js';
import { parseGo } from './go.js';
import { parseJava } from './java.js';
import { hasLexicalSupport, parseLexical } from './lexical.js';
import { parsePython } from './python.js';
import { isTypeScriptFamily, parseTypeScriptFiles, type SourceInput } from './typescript.js';

/**
 * Parser plugin interface. A plugin claims files by language and turns their text into a
 * ParsedFile. TypeScript/JavaScript are handled in batches (see parseTypeScriptFiles).
 */
export interface ParserPlugin {
  name: string;
  handles(language: string | null, path: string): boolean;
  parse(text: string, language: string | null): Promise<ParsedFile> | ParsedFile;
}

export const treeSitterPlugins: ParserPlugin[] = [
  {
    name: 'tree-sitter-python',
    handles: (lang) => lang === 'Python',
    parse: (text) => parsePython(text),
  },
  {
    name: 'tree-sitter-java',
    handles: (lang) => lang === 'Java',
    parse: (text) => parseJava(text),
  },
  { name: 'tree-sitter-go', handles: (lang) => lang === 'Go', parse: (text) => parseGo(text) },
];

export const lexicalPlugin: ParserPlugin = {
  name: 'lexical',
  handles: (lang) => hasLexicalSupport(lang),
  parse: (text, lang) => parseLexical(text, lang),
};

export function usesTypeScriptParser(language: string | null, path: string): boolean {
  return (
    (language === 'TypeScript' ||
      language === 'JavaScript' ||
      language === 'Vue' ||
      language === 'Svelte') &&
    (isTypeScriptFamily(path) || /\.(vue|svelte)$/i.test(path))
  );
}

/**
 * Vue/Svelte single-file components: keep only the <script> blocks (blanking every other line so
 * line numbers stay correct) and parse them as TypeScript.
 */
export function extractComponentScript(text: string): string {
  const lines = text.split('\n');
  const keep = new Array<boolean>(lines.length).fill(false);
  let inside = false;
  lines.forEach((lineText, index) => {
    if (!inside && /<script\b[^>]*>/i.test(lineText)) {
      inside = true;
      if (/<\/script>/i.test(lineText)) inside = false;
      return;
    }
    if (inside && /<\/script>/i.test(lineText)) {
      inside = false;
      return;
    }
    keep[index] = inside;
  });
  return lines.map((lineText, index) => (keep[index] ? lineText : '')).join('\n');
}

export function parseScriptBatch(inputs: SourceInput[]): Map<string, ParsedFile> {
  const parsed = parseTypeScriptFiles(
    inputs.map((input) =>
      /\.(vue|svelte)$/i.test(input.path)
        ? { path: `${input.path}.ts`, text: extractComponentScript(input.text) }
        : input,
    ),
  );
  const results = new Map<string, ParsedFile>();
  for (const [path, file] of parsed) results.set(path.replace(/\.(vue|svelte)\.ts$/i, '.$1'), file);
  return results;
}

/** Parses one non-TypeScript file with the best available plugin. */
export async function parseOtherFile(
  text: string,
  language: string | null,
  path: string,
): Promise<ParsedFile | null> {
  const plugin = [...treeSitterPlugins, lexicalPlugin].find((candidate) =>
    candidate.handles(language, path),
  );
  if (!plugin) return null;
  return plugin.parse(text, language);
}

export { emptyParsedFile };
