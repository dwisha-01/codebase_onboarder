import type { ChunkType, FileKind } from '@onboarder/shared';

export interface ChunkSymbol {
  name: string;
  kind: string;
  startLine: number;
  endLine: number;
  parent: string | null;
}

export interface ChunkInput {
  path: string;
  language: string | null;
  kind: FileKind;
  text: string;
  /** Symbols from static analysis (Tree-sitter / TS compiler / lexical), 1-based inclusive lines. */
  symbols: ChunkSymbol[];
}

export interface Chunk {
  path: string;
  startLine: number;
  endLine: number;
  chunkType: ChunkType;
  symbol: string | null;
  language: string | null;
  content: string;
}

export interface ChunkLimits {
  /** Longest chunk in lines before it is split into windows. */
  maxLines: number;
  /** Longest chunk in characters before it is split into windows. */
  maxChars: number;
  /** Window size and overlap for the line-window fallback. */
  windowLines: number;
  overlapLines: number;
}

export const DEFAULT_CHUNK_LIMITS: ChunkLimits = {
  maxLines: 120,
  maxChars: 6000,
  windowLines: 60,
  overlapLines: 10,
};

const MARKDOWN = /\.(md|mdx|markdown|rst|adoc)$/i;
const YAML = /\.(ya?ml)$/i;
const TOML_INI = /\.(toml|ini|cfg|conf|properties)$|(^|\/)(setup\.cfg|\.editorconfig)$/i;
const JSON_FILE = /\.(json|jsonc|json5)$/i;
/** Lock files are machine-written dependency snapshots: retained for search, but noise for Q&A. */
const LOCK_FILE =
  /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|poetry\.lock|Pipfile\.lock|Cargo\.lock|composer\.lock|Gemfile\.lock|go\.sum|bun\.lockb?)$/i;

export function isChunkable(path: string, kind: FileKind): boolean {
  return kind !== 'other' && !LOCK_FILE.test(path);
}

/**
 * Splits one file into retrieval chunks. Every chunk keeps its file path, 1-based inclusive line
 * range and type. Source files are split at symbol boundaries, documentation at headings, config
 * at top-level sections; anything else (or anything too long) falls back to overlapping line windows.
 */
export function chunkFile(input: ChunkInput, limits: ChunkLimits = DEFAULT_CHUNK_LIMITS): Chunk[] {
  if (!isChunkable(input.path, input.kind)) return [];
  const lines = input.text.replace(/\r\n?/g, '\n').split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  if (lines.every((line) => line.trim() === '')) return [];

  let sections: Section[];
  if (input.kind === 'documentation' && MARKDOWN.test(input.path)) {
    sections = markdownSections(lines);
  } else if (
    (input.kind === 'configuration' || input.kind === 'manifest') &&
    YAML.test(input.path)
  ) {
    sections = yamlSections(lines);
  } else if (
    (input.kind === 'configuration' || input.kind === 'manifest') &&
    TOML_INI.test(input.path)
  ) {
    sections = tomlSections(lines);
  } else if (
    (input.kind === 'configuration' || input.kind === 'manifest') &&
    JSON_FILE.test(input.path)
  ) {
    sections = jsonSections(lines);
  } else if (input.kind === 'source' && input.symbols.length > 0) {
    sections = symbolSections(lines, input.symbols, limits);
  } else {
    sections = [{ start: 1, end: lines.length, type: 'window', symbol: null }];
  }

  if (sections.every((s) => s.type === 'doc_section' || s.type === 'config_section')) {
    sections = mergeSmallSections(sections, limits);
  }

  const chunks: Chunk[] = [];
  for (const section of sections) {
    for (const piece of fitSection(section, lines, limits)) {
      const content = lines.slice(piece.start - 1, piece.end).join('\n');
      if (content.trim() === '') continue;
      chunks.push({
        path: input.path,
        startLine: piece.start,
        endLine: piece.end,
        chunkType: piece.type,
        symbol: piece.symbol,
        language: input.language,
        content,
      });
    }
  }
  return chunks;
}

interface Section {
  start: number;
  end: number;
  type: ChunkType;
  symbol: string | null;
}

/** Splits a section that is too long into overlapping windows; keeps its type and symbol. */
function fitSection(section: Section, lines: string[], limits: ChunkLimits): Section[] {
  const length = section.end - section.start + 1;
  const chars = lines.slice(section.start - 1, section.end).reduce((n, l) => n + l.length + 1, 0);
  if (length <= limits.maxLines && chars <= limits.maxChars) return [section];

  const averageLine = chars / Math.max(length, 1);
  const byChars = Math.max(5, Math.floor(limits.maxChars / Math.max(averageLine, 1)));
  const size = Math.max(1, Math.min(limits.windowLines, byChars));
  const step = Math.max(1, size - Math.min(limits.overlapLines, size - 1));
  const pieces: Section[] = [];
  for (let start = section.start; start <= section.end; start += step) {
    const end = Math.min(section.end, start + size - 1);
    pieces.push({ ...section, start, end });
    if (end === section.end) break;
  }
  // A single line longer than maxChars (minified code slipped through) is truncated by the caller's
  // embedding budget; its chunk still points at the right line.
  return pieces;
}

/**
 * Top-level symbols become chunks; code between them (imports, module-level statements) becomes
 * `module` chunks. A class longer than the limit is split at its methods.
 */
function symbolSections(lines: string[], symbols: ChunkSymbol[], limits: ChunkLimits): Section[] {
  const total = lines.length;
  const valid = symbols
    .filter((s) => s.startLine >= 1 && s.startLine <= total && s.endLine >= s.startLine)
    .map((s) => ({ ...s, endLine: Math.min(s.endLine, total) }));
  const topLevel = outermost(valid);

  const sections: Section[] = [];
  let cursor = 1;
  const pushModule = (start: number, end: number) => {
    if (end < start) return;
    const text = lines.slice(start - 1, end).join('\n');
    if (text.trim() !== '') sections.push({ start, end, type: 'module', symbol: null });
  };

  for (const symbol of topLevel) {
    if (symbol.startLine < cursor) continue; // overlapping ranges from different parsers
    pushModule(cursor, symbol.startLine - 1);
    const length = symbol.endLine - symbol.startLine + 1;
    const children = outermost(
      valid.filter(
        (s) => s !== symbol && s.startLine >= symbol.startLine && s.endLine <= symbol.endLine,
      ),
    );
    if (length > limits.maxLines && children.length > 0) {
      let inner = symbol.startLine;
      for (const child of children) {
        if (child.startLine < inner) continue;
        if (child.startLine > inner) {
          sections.push({
            start: inner,
            end: child.startLine - 1,
            type: 'symbol',
            symbol: symbol.name,
          });
        }
        sections.push({
          start: child.startLine,
          end: child.endLine,
          type: 'symbol',
          symbol: `${symbol.name}.${child.name}`,
        });
        inner = child.endLine + 1;
      }
      if (inner <= symbol.endLine) {
        sections.push({ start: inner, end: symbol.endLine, type: 'symbol', symbol: symbol.name });
      }
    } else {
      sections.push({
        start: symbol.startLine,
        end: symbol.endLine,
        type: 'symbol',
        symbol: symbol.name,
      });
    }
    cursor = symbol.endLine + 1;
  }
  pushModule(cursor, total);
  return mergeTinyModules(sections, lines);
}

/** Symbols not contained in another symbol, sorted by start line. */
function outermost<T extends ChunkSymbol>(symbols: T[]): T[] {
  const sorted = [...symbols].sort((a, b) => a.startLine - b.startLine || b.endLine - a.endLine);
  const result: T[] = [];
  let lastEnd = 0;
  for (const s of sorted) {
    if (s.startLine > lastEnd) {
      result.push(s);
      lastEnd = s.endLine;
    }
  }
  return result;
}

/** Glues blank-ish one- or two-line module gaps onto the following section so chunks stay meaningful. */
function mergeTinyModules(sections: Section[], lines: string[]): Section[] {
  const result: Section[] = [];
  for (let i = 0; i < sections.length; i++) {
    const s = sections[i]!;
    const next = sections[i + 1];
    const nonBlank = lines.slice(s.start - 1, s.end).filter((l) => l.trim() !== '').length;
    if (s.type === 'module' && nonBlank <= 2 && next && next.start === s.end + 1) {
      sections[i + 1] = { ...next, start: s.start };
      continue;
    }
    result.push(s);
  }
  return result;
}

/** Joins short neighbouring sections (one-line YAML keys, tiny headings) up to half a window. */
function mergeSmallSections(sections: Section[], limits: ChunkLimits): Section[] {
  const target = Math.max(8, Math.floor(limits.windowLines / 2));
  const result: Section[] = [];
  for (const section of sections) {
    const last = result[result.length - 1];
    const lastLength = last ? last.end - last.start + 1 : 0;
    const length = section.end - section.start + 1;
    if (
      last &&
      last.end + 1 === section.start &&
      lastLength + length <= target &&
      (lastLength < 8 || length < 8)
    ) {
      const names = [last.symbol, section.symbol].filter((n): n is string => !!n);
      const joined = names.join(', ');
      result[result.length - 1] = {
        ...last,
        end: section.end,
        symbol: joined.length > 80 ? `${joined.slice(0, 77)}...` : joined || null,
      };
    } else {
      result.push(section);
    }
  }
  return result;
}

function headingSections(
  lines: string[],
  isHeading: (line: string, index: number) => string | null,
  type: ChunkType,
): Section[] {
  const starts: { line: number; title: string | null }[] = [{ line: 1, title: null }];
  lines.forEach((line, index) => {
    const title = isHeading(line, index);
    if (title !== null && index > 0) starts.push({ line: index + 1, title });
    else if (title !== null && index === 0) starts[0] = { line: 1, title };
  });
  return starts.map((s, i) => ({
    start: s.line,
    end: (starts[i + 1]?.line ?? lines.length + 1) - 1,
    type,
    symbol: s.title,
  }));
}

function markdownSections(lines: string[]): Section[] {
  let inFence = false;
  return headingSections(
    lines,
    (line) => {
      if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
      if (inFence) return null;
      const match = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
      return match ? match[2]! : null;
    },
    'doc_section',
  );
}

function yamlSections(lines: string[]): Section[] {
  return headingSections(
    lines,
    (line) => {
      const match = /^([A-Za-z0-9_"'.$-][^:#]*?)\s*:(\s|$)/.exec(line);
      return match ? match[1]!.replace(/^["']|["']$/g, '') : null;
    },
    'config_section',
  );
}

function tomlSections(lines: string[]): Section[] {
  return headingSections(
    lines,
    (line) => {
      const match = /^\s*\[{1,2}([^\]]+)\]{1,2}\s*$/.exec(line);
      return match ? match[1]!.trim() : null;
    },
    'config_section',
  );
}

function jsonSections(lines: string[]): Section[] {
  // Pretty-printed JSON: top-level keys sit at the first indentation level.
  const indent = lines
    .map((l) => /^(\s+)"[^"]+"\s*:/.exec(l)?.[1]?.length ?? 0)
    .filter((n) => n > 0);
  if (indent.length === 0) return [{ start: 1, end: lines.length, type: 'window', symbol: null }];
  const top = Math.min(...indent);
  return headingSections(
    lines,
    (line) => {
      const match = /^(\s+)"([^"]+)"\s*:/.exec(line);
      return match && match[1]!.length === top ? match[2]! : null;
    },
    'config_section',
  );
}
