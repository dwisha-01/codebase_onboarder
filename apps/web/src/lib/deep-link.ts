import { RepoPathSchema } from '@onboarder/shared';

export interface LineRange {
  start: number;
  end: number;
}

export interface FileDeepLink {
  path: string | null;
  range: LineRange | null;
}

const MAX_LINE = 10_000_000;

/** "12" -> 12..12, "12-20" -> 12..20, "20-12" -> 12..20. Anything else (0, negatives, text) -> null. */
export function parseLineRange(value: string | null | undefined): LineRange | null {
  if (!value) return null;
  const match = /^\s*(\d+)\s*(?:-\s*(\d+))?\s*$/.exec(value);
  if (!match) return null;
  const a = Number(match[1]);
  const b = match[2] === undefined ? a : Number(match[2]);
  if (a < 1 || b < 1 || a > MAX_LINE || b > MAX_LINE) return null;
  return { start: Math.min(a, b), end: Math.max(a, b) };
}

/** Reads `?path=src/a.ts&line=12-20`. An unsafe or malformed path is ignored (null). */
export function parseFileDeepLink(search: string): FileDeepLink {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const rawPath = params.get('path');
  const path = rawPath !== null && RepoPathSchema.safeParse(rawPath).success ? rawPath : null;
  return { path, range: path ? parseLineRange(params.get('line')) : null };
}

/** Link to a file in the Files tab, optionally highlighting a line or range. Keeps "/" readable. */
export function fileHref(
  analysisId: string,
  path: string,
  line?: number | LineRange | null,
): string {
  const encodedPath = path.split('/').map(encodeURIComponent).join('/');
  let href = `/analysis/${encodeURIComponent(analysisId)}/files?path=${encodedPath}`;
  if (typeof line === 'number') href += `&line=${line}`;
  else if (line)
    href += `&line=${line.start === line.end ? line.start : `${line.start}-${line.end}`}`;
  return href;
}

/** The Files tab with one symbol selected: its lines highlighted and its impact panel open. */
export function symbolHref(
  analysisId: string,
  path: string,
  symbol: string,
  range?: LineRange | null,
  depth?: number,
): string {
  return `${fileHref(analysisId, path, range)}&symbol=${encodeURIComponent(symbol)}${depth && depth !== 3 ? `&depth=${depth}` : ''}`;
}

/** The Impact tab's symbol graph for one symbol. */
export function symbolImpactHref(
  analysisId: string,
  path: string,
  symbol: string,
  depth = 3,
): string {
  const encodedPath = path.split('/').map(encodeURIComponent).join('/');
  return `/analysis/${encodeURIComponent(analysisId)}/impact?path=${encodedPath}&symbol=${encodeURIComponent(symbol)}&depth=${depth}`;
}

/** Depth from a query string: 1..10, default 3. */
export function parseDepth(value: string | null): number {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 ? Math.min(10, n) : 3;
}
