import type { SearchResponse } from '@onboarder/shared';
import { useEffect, useState } from 'react';

export function useDebounced<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

/** Splits text into plain and marked segments from [start, end) ranges (overlaps and out-of-range ends are tolerated). */
export function markRanges(text: string, ranges: readonly (readonly [number, number])[]) {
  const parts: { text: string; mark: boolean }[] = [];
  let cursor = 0;
  for (const [start, end] of [...ranges].sort((a, b) => a[0] - b[0])) {
    const s = Math.max(start, cursor);
    const e = Math.min(end, text.length);
    if (e <= s) continue;
    if (s > cursor) parts.push({ text: text.slice(cursor, s), mark: false });
    parts.push({ text: text.slice(s, e), mark: true });
    cursor = e;
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor), mark: false });
  return parts;
}

export type SearchResult = {
  key: string;
  path: string;
  line?: number;
  language: string | null;
  role: string;
  kind: 'path' | 'line';
  text?: string;
  ranges?: [number, number][];
  /** True for the first content line of each file, where the file header is shown. */
  firstOfFile: boolean;
};

/** One flat, keyboard-navigable list: path matches first, then content lines grouped by file. */
export function flattenResults(
  data: SearchResponse,
  filters: { language: string; role: string },
): SearchResult[] {
  const keep = (r: { language: string | null; role: string }) =>
    (!filters.language || r.language === filters.language) &&
    (!filters.role || r.role === filters.role);
  const results: SearchResult[] = [];
  for (const p of data.pathMatches.filter(keep)) {
    results.push({
      key: `p:${p.path}`,
      path: p.path,
      language: p.language,
      role: p.role,
      kind: 'path',
      firstOfFile: false,
    });
  }
  for (const c of data.contentMatches.filter(keep)) {
    c.lines.forEach((l, index) => {
      results.push({
        key: `c:${c.path}:${l.line}`,
        path: c.path,
        line: l.line,
        language: c.language,
        role: c.role,
        kind: 'line',
        text: l.text,
        ranges: l.ranges,
        firstOfFile: index === 0,
      });
    });
  }
  return results;
}
