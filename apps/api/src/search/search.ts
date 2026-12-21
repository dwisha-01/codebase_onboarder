/**
 * Code search over the FTS5 table `file_search` (trigram tokenizer: case-insensitive substring
 * matching, good for identifiers like getUserById).
 *
 * User input is never passed to FTS5 as query syntax. Each term becomes a double-quoted string
 * (embedded quotes doubled), so characters like * : ( ) - ^ and the words AND / OR / NEAR are
 * matched literally instead of being parsed as operators.
 */

export const MIN_TERM_LENGTH = 3; // the trigram tokenizer needs at least three characters
const MAX_TERMS = 8;
const MAX_LINES_PER_FILE = 5;
const MAX_LINE_LENGTH = 300;

export interface SearchTerms {
  /** Terms used for matching (phrases keep their spaces). */
  terms: string[];
  /** FTS5 MATCH expression, or null when no term is long enough. */
  match: string | null;
  message: string | null;
}

/** `"exact phrase" other words` -> ["exact phrase", "other", "words"]. Unbalanced quotes are treated literally. */
export function splitQuery(query: string): string[] {
  const terms: string[] = [];
  const pattern = /"([^"]+)"|(\S+)/g;
  for (const match of query.matchAll(pattern)) {
    const term = (match[1] ?? match[2] ?? '').trim();
    if (term) terms.push(term);
  }
  return terms;
}

export function buildSearchTerms(query: string): SearchTerms {
  const all = splitQuery(query);
  const terms = [...new Set(all.filter((t) => [...t].length >= MIN_TERM_LENGTH))].slice(
    0,
    MAX_TERMS,
  );
  if (terms.length === 0) {
    return {
      terms: [],
      match: null,
      message: `Content search needs terms of at least ${MIN_TERM_LENGTH} characters.`,
    };
  }
  const match = terms.map((term) => `"${term.replace(/"/g, '""')}"`).join(' AND ');
  return { terms, match, message: null };
}

export interface MatchedLine {
  line: number;
  text: string;
  ranges: [number, number][];
}

/**
 * Lines of `content` containing any term (case-insensitive), with match ranges. Long lines are cut
 * to a window around the first match and the ranges shifted to fit.
 */
export function matchingLines(
  content: string,
  terms: string[],
  maxLines = MAX_LINES_PER_FILE,
): MatchedLine[] {
  const lowered = terms.map((t) => t.toLowerCase());
  const results: MatchedLine[] = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length && results.length < maxLines; i++) {
    const text = lines[i]!;
    const lower = text.toLowerCase();
    const ranges: [number, number][] = [];
    for (const term of lowered) {
      let from = 0;
      for (;;) {
        const at = lower.indexOf(term, from);
        if (at === -1) break;
        ranges.push([at, at + term.length]);
        from = at + term.length;
      }
    }
    if (ranges.length === 0) continue;
    ranges.sort((a, b) => a[0] - b[0]);
    if (text.length <= MAX_LINE_LENGTH) {
      results.push({ line: i + 1, text, ranges });
      continue;
    }
    const start = Math.max(0, ranges[0]![0] - 80);
    const end = Math.min(text.length, start + MAX_LINE_LENGTH);
    results.push({
      line: i + 1,
      text: text.slice(start, end),
      ranges: ranges
        .filter(([a, b]) => a >= start && b <= end)
        .map(([a, b]) => [a - start, b - start]),
    });
  }
  return results;
}

/** Escapes a value for `LIKE ... ESCAPE '\'`. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}
