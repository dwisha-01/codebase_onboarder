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
