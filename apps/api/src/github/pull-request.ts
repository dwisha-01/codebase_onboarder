import {
  PULL_REQUEST_NOTE,
  parsePullRequestUrl,
  roleOf,
  type PullRequestFile,
  type PullRequestResponse,
} from '@onboarder/shared';
import type { Db } from '../db/database.js';
import type { AnalysisRow } from '../analyses/read-service.js';
import { impactOf } from '../graph/impact.js';
import { HttpError } from '../http/errors.js';
import { githubGet } from './api.js';

/** GitHub returns files 100 per page and stops listing after 3000; we read at most 3 pages. */
const MAX_FILE_PAGES = 3;
const PER_PAGE = 100;
const IMPACT_DEPTH = 3;
const MAX_LIST = 50;

export interface GithubPull {
  number: number;
  title: string;
  state: 'open' | 'closed';
  merged_at: string | null;
  draft?: boolean;
  html_url: string;
  user: { login: string } | null;
  base: { ref: string; sha: string };
  head: { ref: string };
  additions: number;
  deletions: number;
  changed_files: number;
}

export interface GithubPullFile {
  filename: string;
  previous_filename?: string;
  status: string;
  additions: number;
  deletions: number;
}

const STATUS: Record<string, PullRequestFile['status']> = {
  added: 'added',
  removed: 'removed',
  modified: 'modified',
  renamed: 'renamed',
  changed: 'modified',
  copied: 'added',
};

const stem = (path: string) => {
  const base = path.slice(path.lastIndexOf('/') + 1);
  const dot = base.indexOf('.');
  return (dot > 0 ? base.slice(0, dot) : base).toLowerCase();
};

/** Maps a pull request's changed files onto the analysis: reach, endpoints, entry points, tests. */
export function buildPullRequestReport(
  db: Db,
  analysis: AnalysisRow,
  pull: GithubPull,
  changed: GithubPullFile[],
): PullRequestResponse {
  const id = analysis.id;
  const fileRows = db
    .prepare('SELECT path, kind, language FROM files WHERE analysis_id = ?')
    .all(id) as { path: string; kind: string; language: string | null }[];
  const files = new Map(fileRows.map((f) => [f.path, f]));
  const edges = db
    .prepare('SELECT source, target FROM graph_edges WHERE analysis_id = ?')
    .all(id) as { source: string; target: string }[];
  const entries = new Set(
    (
      db.prepare('SELECT path FROM graph_nodes WHERE analysis_id = ? AND is_entry = 1').all(id) as {
        path: string;
      }[]
    ).map((r) => r.path),
  );
  const endpointRows = db
    .prepare(
      'SELECT method, route, path, line FROM endpoints WHERE analysis_id = ? ORDER BY path, line',
    )
    .all(id) as { method: string; route: string; path: string; line: number }[];
  const endpointsIn = new Map<string, typeof endpointRows>();
  for (const e of endpointRows) endpointsIn.set(e.path, [...(endpointsIn.get(e.path) ?? []), e]);
  const roleOfPath = (path: string) => {
    const f = files.get(path);
    return f ? roleOf(path, f.kind) : null;
  };
  const testFiles = fileRows.filter((f) => roleOf(f.path, f.kind) === 'test').map((f) => f.path);
  const directImporters = new Map<string, number>();
  for (const e of edges) directImporters.set(e.target, (directImporters.get(e.target) ?? 0) + 1);

  const changedPaths = new Set(changed.map((f) => f.filename));
  const affected = new Set<string>();
  const out: PullRequestFile[] = [];

  for (const f of changed) {
    // A rename or deletion changes what the old path's importers see.
    const lookup = files.has(f.filename) ? f.filename : (f.previous_filename ?? f.filename);
    const inAnalysis = files.has(lookup);
    const reach = inAnalysis
      ? impactOf(lookup, edges, IMPACT_DEPTH).affected.map((a) => a.path)
      : [];
    for (const p of reach) if (!changedPaths.has(p)) affected.add(p);
    const stemName = stem(lookup);
    const tests = new Set(reach.filter((p) => roleOfPath(p) === 'test'));
    if (stemName.length > 2)
      for (const t of testFiles) if (t !== lookup && stem(t) === stemName) tests.add(t);
    if (roleOfPath(lookup) === 'test') tests.delete(lookup);
    out.push({
      path: f.filename,
      previousPath: f.previous_filename ?? null,
      status: STATUS[f.status] ?? 'other',
      additions: f.additions,
      deletions: f.deletions,
      inAnalysis,
      role: roleOfPath(lookup) ?? (inAnalysis ? null : roleOf(f.filename, 'source')),
      language: files.get(lookup)?.language ?? null,
      isEntry: entries.has(lookup),
      usedBy: inAnalysis ? (directImporters.get(lookup) ?? 0) : 0,
      affected: reach.length,
      endpoints: (endpointsIn.get(lookup) ?? []).map(({ method, route, path, line }) => ({
        method,
        route,
        path,
        line,
      })),
      tests: [...tests].sort(),
    });
  }

  const endpoints = [
    ...out.flatMap((f) => f.endpoints.map((e) => ({ ...e, changedDirectly: true }))),
    ...[...affected]
      .sort()
      .flatMap((p) => (endpointsIn.get(p) ?? []).map((e) => ({ ...e, changedDirectly: false }))),
  ];
  const removedPaths = new Set(
    changed
      .filter((f) => f.status === 'removed' || f.status === 'renamed')
      .map((f) => (f.status === 'renamed' ? f.previous_filename : f.filename))
      .filter((p): p is string => !!p && files.has(p)),
  );
  const brokenImports = edges
    .filter((e) => removedPaths.has(e.target) && !changedPaths.has(e.source))
    .map((e) => ({ path: e.source, imports: e.target }))
    .sort((a, b) => a.path.localeCompare(b.path));
  const sources = out.filter(
    (f) => f.status !== 'removed' && (f.role === 'app' || (f.role === null && !f.inAnalysis)),
  );

  return {
    note: PULL_REQUEST_NOTE,
    pr: {
      number: pull.number,
      title: pull.title,
      author: pull.user?.login ?? null,
      state: pull.merged_at ? 'merged' : pull.state,
      draft: pull.draft === true,
      url: pull.html_url,
      baseRef: pull.base.ref,
      baseSha: pull.base.sha,
      headRef: pull.head.ref,
      additions: pull.additions,
      deletions: pull.deletions,
      changedFiles: pull.changed_files,
    },
    analysisCommit: analysis.commit_sha,
    baseMatches: !!analysis.commit_sha && analysis.commit_sha === pull.base.sha,
    files: out,
    truncated: pull.changed_files > changed.length,
    summary: {
      affectedFiles: [...affected].sort().slice(0, MAX_LIST),
      affectedCount: affected.size,
      endpoints: endpoints.slice(0, MAX_LIST),
      entryPointsTouched: [
        ...new Set([
          ...out.filter((f) => f.isEntry).map((f) => f.path),
          ...[...affected].filter((p) => entries.has(p)),
        ]),
      ].sort(),
      tests: [...new Set(out.flatMap((f) => f.tests))].sort().slice(0, MAX_LIST),
      untested: sources.filter((f) => f.tests.length === 0).map((f) => f.path),
      brokenImports: brokenImports.slice(0, MAX_LIST),
      reviewFirst: [...out]
        .filter((f) => f.affected > 0 || f.isEntry || f.endpoints.length > 0)
        .sort(
          (a, b) =>
            Number(b.isEntry) - Number(a.isEntry) ||
            b.affected - a.affected ||
            b.endpoints.length - a.endpoints.length ||
            a.path.localeCompare(b.path),
        )
        .slice(0, 3)
        .map((f) => f.path),
    },
  };
}

/** Fetches the pull request from GitHub (it must belong to the analyzed repository) and maps it. */
export async function pullRequestReport(options: {
  db: Db;
  analysis: AnalysisRow;
  url: string;
  token: string | null;
  fetch?: typeof fetch;
}): Promise<PullRequestResponse> {
  const ref = parsePullRequestUrl(options.url);
  if (!ref)
    throw new HttpError(
      400,
      'validation_error',
      'Paste a pull request link like https://github.com/owner/repo/pull/123.',
    );
  const { analysis } = options;
  if (
    ref.owner.toLowerCase() !== analysis.owner.toLowerCase() ||
    ref.name.toLowerCase() !== analysis.name.toLowerCase()
  )
    throw new HttpError(
      400,
      'pull_request_other_repository',
      `That pull request is in ${ref.owner}/${ref.name}, but this analysis is of ${analysis.owner}/${analysis.name}.`,
    );
  const base = `/repos/${encodeURIComponent(analysis.owner)}/${encodeURIComponent(analysis.name)}/pulls/${ref.number}`;
  const request = { token: options.token, fetch: options.fetch };
  const pull = await githubGet<GithubPull>(base, request);
  const changed: GithubPullFile[] = [];
  for (let page = 1; page <= MAX_FILE_PAGES; page++) {
    const batch = await githubGet<GithubPullFile[]>(
      `${base}/files?per_page=${PER_PAGE}&page=${page}`,
      request,
    );
    changed.push(...batch);
    if (batch.length < PER_PAGE) break;
  }
  return buildPullRequestReport(options.db, analysis, pull, changed);
}
