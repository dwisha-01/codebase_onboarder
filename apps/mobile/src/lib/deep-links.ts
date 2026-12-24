import { RepoPathSchema } from '@onboarder/shared';

/** A place in a file of an analysis, as opened from a link (and, later, from Ask citations). */
export interface FileTarget {
  analysisId: string;
  path: string;
  /** 1-based first and last line to highlight. */
  start?: number;
  end?: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** In-app route for a file (expo-router path with query). */
export function fileHref(target: FileTarget): string {
  const query = new URLSearchParams({ path: target.path });
  if (target.start) query.set('start', String(target.start));
  if (target.end && target.end !== target.start) query.set('end', String(target.end));
  return `/analysis/${target.analysisId}/file?${query.toString()}`;
}

/** Turns line numbers from a link into a valid range, or none. */
export function lineRange(start: unknown, end: unknown): { start?: number; end?: number } {
  const toLine = (value: unknown) => {
    const n = typeof value === 'string' ? Number(value) : NaN;
    return Number.isInteger(n) && n >= 1 && n <= 10_000_000 ? n : undefined;
  };
  const a = toLine(start);
  const b = toLine(end);
  if (a === undefined) return {};
  if (b === undefined || b < a) return { start: a, end: a };
  return { start: a, end: b };
}

/**
 * Parses an `onboarder://analysis/<id>/file?path=...&start=..&end=..` link (or the same path as
 * an https link to the app). Returns null for anything else, including unsafe paths.
 */
export function parseFileLink(link: string): FileTarget | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  // For onboarder://analysis/<id>/file the host is "analysis"; for https it is part of the path.
  const segments = [url.protocol === 'onboarder:' ? url.hostname : '', ...url.pathname.split('/')]
    .filter(Boolean)
    .map((segment) => decodeURIComponent(segment));
  if (segments.length !== 3 || segments[0] !== 'analysis' || segments[2] !== 'file') return null;
  const analysisId = segments[1]!;
  if (!UUID.test(analysisId)) return null;
  const path = RepoPathSchema.safeParse(url.searchParams.get('path') ?? '');
  if (!path.success) return null;
  return {
    analysisId: analysisId.toLowerCase(),
    path: path.data,
    ...lineRange(
      url.searchParams.get('start') ?? undefined,
      url.searchParams.get('end') ?? undefined,
    ),
  };
}
