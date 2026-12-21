import fs from 'node:fs/promises';
import path from 'node:path';
import {
  STATIC_RELATIONSHIPS_NOTE,
  type AnalysisStage,
  type AnalysisSummary,
  type ArchitectureResponse,
  type DependenciesResponse,
  type EndpointsResponse,
  type FileContentResponse,
  type FileKind,
  type FilesResponse,
  type GraphResponse,
  type ImpactResponse,
  type OverviewResponse,
  type SearchResponse,
} from '@onboarder/shared';
import type { Config } from '../config.js';
import type { Db } from '../db/database.js';
import { impactOf } from '../graph/impact.js';
import { HttpError } from '../http/errors.js';
import { safeJoin } from '../ingestion/fs-utils.js';
import { buildSearchTerms, escapeLike, matchingLines } from '../search/search.js';
import { analysisDataDir } from './pipeline.js';

interface AnalysisRow {
  id: string;
  repo_url: string;
  owner: string;
  name: string;
  requested_ref: string | null;
  resolved_ref: string | null;
  commit_sha: string | null;
  created_at: string;
  stage: AnalysisStage;
}

interface NodeRow {
  path: string;
  language: string | null;
  kind: FileKind;
  directory: string;
  grp: string;
  layer: string | null;
  fan_in: number;
  fan_out: number;
  cycle_id: number | null;
  is_entry: number;
  entry_reasons_json: string;
}

const UNKNOWN_LIST_LIMIT = 200;

const toSummary = (row: AnalysisRow): AnalysisSummary => ({
  analysisId: row.id,
  repoUrl: row.repo_url,
  owner: row.owner,
  name: row.name,
  requestedRef: row.requested_ref,
  resolvedRef: row.resolved_ref,
  commitSha: row.commit_sha,
  stage: row.stage,
  createdAt: row.created_at,
});

/** Read-only queries for the dashboard. Everything returned was computed when the job finished. */
export class AnalysisReadService {
  constructor(
    private readonly db: Db,
    private readonly config: Config,
  ) {}

  private analysisRow(id: string): AnalysisRow | undefined {
    return this.db
      .prepare(
        `SELECT a.id, a.repo_url, a.owner, a.name, a.requested_ref, a.resolved_ref, a.commit_sha, a.created_at, j.stage
           FROM analyses a JOIN jobs j ON j.analysis_id = a.id WHERE a.id = ?`,
      )
      .get(id) as AnalysisRow | undefined;
  }

  /** 404 for unknown ids; 409 while the job is still running or after it failed. */
  private requireReady(id: string): AnalysisRow {
    const row = this.analysisRow(id);
    if (!row) throw new HttpError(404, 'analysis_not_found', 'No analysis with this id.');
    if (row.stage !== 'ready') {
      throw new HttpError(
        409,
        'analysis_not_ready',
        `This analysis is "${row.stage}", so its results are not available yet.`,
        { stage: row.stage },
      );
    }
    return row;
  }

  recent(limit: number): AnalysisSummary[] {
    const rows = this.db
      .prepare(
        `SELECT a.id, a.repo_url, a.owner, a.name, a.requested_ref, a.resolved_ref, a.commit_sha, a.created_at, j.stage
           FROM analyses a JOIN jobs j ON j.analysis_id = a.id ORDER BY a.created_at DESC, a.id LIMIT ?`,
      )
      .all(limit) as AnalysisRow[];
    return rows.map(toSummary);
  }

  private architectureData(id: string): Omit<ArchitectureResponse, 'note'> {
    const row = this.db
      .prepare('SELECT data_json FROM architecture WHERE analysis_id = ?')
      .get(id) as { data_json: string } | undefined;
    return row
      ? (JSON.parse(row.data_json) as Omit<ArchitectureResponse, 'note'>)
      : { layers: [], groups: [], technologies: [], entryPoints: [] };
  }

  overview(id: string): OverviewResponse {
    const row = this.requireReady(id);
    const count = (sql: string) => (this.db.prepare(sql).get(id) as { n: number }).n;
    const architecture = this.architectureData(id);
    const languages = this.db
      .prepare(
        `SELECT language, COUNT(*) AS files, SUM(line_count) AS lines FROM files
          WHERE analysis_id = ? AND language IS NOT NULL AND kind = 'source'
          GROUP BY language ORDER BY lines DESC, language`,
      )
      .all(id) as { language: string; files: number; lines: number }[];
    const stats = this.db
      .prepare('SELECT stats_json FROM scan_summaries WHERE analysis_id = ?')
      .get(id) as { stats_json: string } | undefined;
    const scanStats = stats
      ? (JSON.parse(stats.stats_json) as {
          truncatedBy: string | null;
          omittedByReason: Record<string, number>;
        })
      : null;

    const counts = {
      files: count('SELECT COUNT(*) AS n FROM files WHERE analysis_id = ?'),
      sourceFiles: count(
        "SELECT COUNT(*) AS n FROM files WHERE analysis_id = ? AND kind = 'source'",
      ),
      omittedFiles: count(
        "SELECT COUNT(*) AS n FROM omitted_files WHERE analysis_id = ? AND reason <> 'ignored_directory'",
      ),
      lines: count(
        "SELECT COALESCE(SUM(line_count), 0) AS n FROM files WHERE analysis_id = ? AND kind = 'source'",
      ),
      symbols: count('SELECT COUNT(*) AS n FROM symbols WHERE analysis_id = ?'),
      exportedSymbols: count(
        'SELECT COUNT(*) AS n FROM symbols WHERE analysis_id = ? AND exported = 1',
      ),
      endpoints: count('SELECT COUNT(*) AS n FROM endpoints WHERE analysis_id = ?'),
      imports: count('SELECT COUNT(*) AS n FROM imports WHERE analysis_id = ?'),
      internalEdges: count('SELECT COUNT(*) AS n FROM graph_edges WHERE analysis_id = ?'),
      cycles: count('SELECT COUNT(*) AS n FROM graph_cycles WHERE analysis_id = ?'),
      entryPoints: architecture.entryPoints.length,
    };

    const primary = languages[0]?.language;
    const summaryParts = [
      `${row.owner}/${row.name} is ${primary ? `mainly ${primary}` : 'a repository'} with ${counts.sourceFiles} source files (${counts.lines.toLocaleString('en-US')} lines)${languages.length > 1 ? ` in ${languages.length} languages` : ''}.`,
    ];
    if (architecture.technologies.length > 0) {
      summaryParts.push(
        `Detected technologies include ${architecture.technologies
          .slice(0, 6)
          .map((t) => t.name)
          .join(', ')}.`,
      );
    }
    summaryParts.push(
      `Static analysis found ${counts.symbols} symbols, ${counts.internalEdges} internal import relationships${counts.cycles > 0 ? ` (${counts.cycles} circular group${counts.cycles === 1 ? '' : 's'})` : ''} and ${counts.endpoints} HTTP endpoint${counts.endpoints === 1 ? '' : 's'}.`,
    );
    if (architecture.entryPoints.length > 0) {
      summaryParts.push(
        `Likely entry points: ${architecture.entryPoints
          .slice(0, 3)
          .map((e) => e.path)
          .join(', ')}.`,
      );
    }

    return {
      note: STATIC_RELATIONSHIPS_NOTE,
      analysis: toSummary(row),
      summary: summaryParts.join(' '),
      counts,
      filesByKind: this.db
        .prepare(
          'SELECT kind, COUNT(*) AS count FROM files WHERE analysis_id = ? GROUP BY kind ORDER BY count DESC, kind',
        )
        .all(id) as { kind: FileKind; count: number }[],
      languages,
      technologies: architecture.technologies,
      entryPoints: architecture.entryPoints,
      runSignals: this.db
        .prepare(
          'SELECT kind, name, value, path, line FROM run_signals WHERE analysis_id = ? ORDER BY kind, path, line',
        )
        .all(id) as OverviewResponse['runSignals'],
      scan: {
        truncatedBy: scanStats?.truncatedBy ?? null,
        omittedByReason: scanStats?.omittedByReason ?? {},
      },
    };
  }

  files(id: string): FilesResponse {
    this.requireReady(id);
    const files = this.db
      .prepare(
        `SELECT f.path, f.language, f.kind, f.size_bytes, f.line_count, f.text_retained, f.text_omitted_reason, fa.parser, fa.status
           FROM files f LEFT JOIN file_analyses fa ON fa.analysis_id = f.analysis_id AND fa.path = f.path
          WHERE f.analysis_id = ? ORDER BY f.path`,
      )
      .all(id) as {
      path: string;
      language: string | null;
      kind: FileKind;
      size_bytes: number;
      line_count: number;
      text_retained: number;
      text_omitted_reason: string | null;
      parser: string | null;
      status: string | null;
    }[];
    return {
      files: files.map((f) => ({
        path: f.path,
        language: f.language,
        kind: f.kind,
        sizeBytes: f.size_bytes,
        lineCount: f.line_count,
        textRetained: f.text_retained === 1,
        textOmittedReason: f.text_omitted_reason,
        parser: f.parser,
        parseStatus: f.status,
      })),
      omitted: this.db
        .prepare(
          'SELECT path, reason, size_bytes AS sizeBytes FROM omitted_files WHERE analysis_id = ? ORDER BY path',
        )
        .all(id) as FilesResponse['omitted'],
    };
  }

  /**
   * Text of one analyzed file. The path must exist in this analysis' file list (exact match), the
   * on-disk copy must resolve inside the analysis folder and must not be a symlink, and at most
   * FILE_VIEW_MAX_BYTES are returned.
   */
  async fileContent(id: string, filePath: string): Promise<FileContentResponse> {
    this.requireReady(id);
    const row = this.db
      .prepare(
        'SELECT path, language, kind, size_bytes, line_count, preview, preview_truncated, text_retained, text_omitted_reason FROM files WHERE analysis_id = ? AND path = ?',
      )
      .get(id, filePath) as
      | {
          path: string;
          language: string | null;
          kind: FileKind;
          size_bytes: number;
          line_count: number;
          preview: string;
          preview_truncated: number;
          text_retained: number;
          text_omitted_reason: string | null;
        }
      | undefined;
    if (!row) {
      const omitted = this.db
        .prepare('SELECT reason FROM omitted_files WHERE analysis_id = ? AND path = ?')
        .get(id, filePath) as { reason: string } | undefined;
      throw omitted
        ? new HttpError(404, 'file_omitted', `This file was not analyzed (${omitted.reason}).`, {
            reason: omitted.reason,
          })
        : new HttpError(404, 'file_not_found', 'No such file in this analysis.');
    }
    const maxBytes = this.config.limits.fileViewMaxBytes;
    const base = {
      path: row.path,
      language: row.language,
      kind: row.kind,
      sizeBytes: row.size_bytes,
      lineCount: row.line_count,
      maxBytes,
      textOmittedReason: row.text_omitted_reason,
    };

    if (row.text_retained !== 1) {
      return {
        ...base,
        text: row.preview,
        source: 'preview',
        truncated: row.preview_truncated === 1,
      };
    }

    const filesDir = path.join(analysisDataDir(this.config, id), 'files');
    let target: string;
    try {
      target = safeJoin(filesDir, row.path);
    } catch {
      throw new HttpError(400, 'unsafe_path', 'This path cannot be served.');
    }
    const stat = await fs.lstat(target).catch(() => null);
    if (!stat)
      throw new HttpError(404, 'file_text_missing', 'The retained text for this file is missing.');
    if (stat.isSymbolicLink() || !stat.isFile())
      throw new HttpError(400, 'unsafe_path', 'This path cannot be served.');
    const [realBase, realTarget] = await Promise.all([fs.realpath(filesDir), fs.realpath(target)]);
    if (!realTarget.startsWith(realBase + path.sep))
      throw new HttpError(400, 'unsafe_path', 'This path cannot be served.');

    const handle = await fs.open(realTarget, 'r');
    try {
      const buffer = Buffer.alloc(Math.min(stat.size, maxBytes));
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      const truncated = stat.size > maxBytes;
      // stream: true drops an incomplete trailing character instead of emitting U+FFFD.
      const text = new TextDecoder('utf-8').decode(buffer.subarray(0, bytesRead), {
        stream: truncated,
      });
      return { ...base, text, source: 'full', truncated };
    } finally {
      await handle.close();
    }
  }

  dependencies(id: string): DependenciesResponse {
    this.requireReady(id);
    const manifests = this.db
      .prepare(
        'SELECT path, ecosystem, package_name, data_json, error FROM manifests WHERE analysis_id = ? ORDER BY path',
      )
      .all(id) as {
      path: string;
      ecosystem: string;
      package_name: string | null;
      data_json: string;
      error: string | null;
    }[];
    const totals = Object.fromEntries(
      (
        this.db
          .prepare(
            'SELECT classification, COUNT(*) AS n FROM imports WHERE analysis_id = ? GROUP BY classification',
          )
          .all(id) as { classification: string; n: number }[]
      ).map((r) => [r.classification, r.n]),
    );
    const external = this.db
      .prepare(
        `SELECT COALESCE(package_name, specifier) AS packageName, classification, COUNT(*) AS importCount,
                COUNT(DISTINCT path) AS fileCount, GROUP_CONCAT(DISTINCT path) AS files
           FROM imports WHERE analysis_id = ? AND classification <> 'internal'
          GROUP BY COALESCE(package_name, specifier), classification
          ORDER BY importCount DESC, packageName`,
      )
      .all(id) as {
      packageName: string;
      classification: 'third_party' | 'standard_library' | 'unknown';
      importCount: number;
      fileCount: number;
      files: string;
    }[];
    const unknown = this.db
      .prepare(
        `SELECT path, line, specifier, reason FROM imports WHERE analysis_id = ? AND classification = 'unknown' ORDER BY path, line LIMIT ?`,
      )
      .all(id, UNKNOWN_LIST_LIMIT + 1) as DependenciesResponse['unknown'];
    const internal = this.db
      .prepare(
        `SELECT COUNT(*) AS imports, COUNT(DISTINCT path) AS files FROM imports WHERE analysis_id = ? AND classification = 'internal'`,
      )
      .get(id) as { imports: number; files: number };
    const edges = (
      this.db.prepare('SELECT COUNT(*) AS n FROM graph_edges WHERE analysis_id = ?').get(id) as {
        n: number;
      }
    ).n;

    return {
      note: STATIC_RELATIONSHIPS_NOTE,
      totals,
      declared: manifests.map((m) => ({
        manifest: m.path,
        ecosystem: m.ecosystem,
        packageName: m.package_name,
        error: m.error,
        dependencies: (
          JSON.parse(m.data_json) as {
            dependencies: { name: string; version: string | null; scope: string }[];
          }
        ).dependencies,
      })),
      external: external.map((e) => ({
        packageName: e.packageName,
        classification: e.classification,
        importCount: e.importCount,
        fileCount: e.fileCount,
        sampleFiles: e.files.split(',').sort().slice(0, 3),
      })),
      internal: { imports: internal.imports, edges, filesWithImports: internal.files },
      unknown: unknown.slice(0, UNKNOWN_LIST_LIMIT),
      unknownTruncated: unknown.length > UNKNOWN_LIST_LIMIT,
    };
  }

  private nodes(id: string): NodeRow[] {
    return this.db
      .prepare(
        'SELECT path, language, kind, directory, grp, layer, fan_in, fan_out, cycle_id, is_entry, entry_reasons_json FROM graph_nodes WHERE analysis_id = ?',
      )
      .all(id) as NodeRow[];
  }

  private edges(
    id: string,
  ): { source: string; target: string; import_count: number; line: number; type_only: number }[] {
    return this.db
      .prepare(
        'SELECT source, target, import_count, line, type_only FROM graph_edges WHERE analysis_id = ? ORDER BY source, target',
      )
      .all(id) as {
      source: string;
      target: string;
      import_count: number;
      line: number;
      type_only: number;
    }[];
  }

  graph(
    id: string,
    query: {
      directory?: string;
      language?: string;
      minFanIn?: number;
      focus?: string;
      depth: number;
      maxNodes?: number;
      maxEdges?: number;
    },
  ): GraphResponse {
    this.requireReady(id);
    const allNodes = this.nodes(id);
    const allEdges = this.edges(id);
    const maxNodes = Math.min(
      query.maxNodes ?? this.config.limits.graphMaxNodes,
      this.config.limits.graphMaxNodes,
    );
    const maxEdges = Math.min(
      query.maxEdges ?? this.config.limits.graphMaxEdges,
      this.config.limits.graphMaxEdges,
    );

    let candidates = allNodes;
    const directory = query.directory?.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (directory)
      candidates = candidates.filter(
        (n) => n.path === directory || n.path.startsWith(`${directory}/`),
      );
    if (query.language) {
      const language = query.language.toLowerCase();
      candidates = candidates.filter((n) => n.language?.toLowerCase() === language);
    }
    if (query.minFanIn !== undefined)
      candidates = candidates.filter((n) => n.fan_in >= query.minFanIn!);
    if (query.focus) {
      if (!allNodes.some((n) => n.path === query.focus))
        throw new HttpError(
          404,
          'file_not_in_graph',
          'This file is not part of the dependency graph.',
        );
      const neighbourhood = this.neighbourhood(query.focus, allEdges, query.depth);
      candidates = candidates.filter((n) => neighbourhood.has(n.path));
    }

    const matchedPaths = new Set(candidates.map((n) => n.path));
    const matchedEdges = allEdges.filter(
      (e) => matchedPaths.has(e.source) && matchedPaths.has(e.target),
    );
    // Keep the most connected files when the graph is too large to return in full.
    const selected = [...candidates]
      .sort(
        (a, b) =>
          (query.focus && a.path === query.focus
            ? -1
            : query.focus && b.path === query.focus
              ? 1
              : 0) ||
          b.fan_in + b.fan_out - (a.fan_in + a.fan_out) ||
          (a.path < b.path ? -1 : 1),
      )
      .slice(0, maxNodes)
      .sort((a, b) => (a.path < b.path ? -1 : 1));
    const selectedPaths = new Set(selected.map((n) => n.path));
    const edgesAmongSelected = matchedEdges.filter(
      (e) => selectedPaths.has(e.source) && selectedPaths.has(e.target),
    );
    const edges = edgesAmongSelected.slice(0, maxEdges);

    const cycles = (
      this.db
        .prepare(
          'SELECT cycle_id, size, files_json FROM graph_cycles WHERE analysis_id = ? ORDER BY cycle_id',
        )
        .all(id) as { cycle_id: number; size: number; files_json: string }[]
    )
      .map((c) => ({ id: c.cycle_id, size: c.size, files: JSON.parse(c.files_json) as string[] }))
      .filter((c) => c.files.some((f) => selectedPaths.has(f)));

    return {
      note: STATIC_RELATIONSHIPS_NOTE,
      nodes: selected.map((n) => ({
        id: n.path,
        path: n.path,
        language: n.language,
        kind: n.kind,
        directory: n.directory,
        group: n.grp,
        layer: n.layer,
        fanIn: n.fan_in,
        fanOut: n.fan_out,
        cycleId: n.cycle_id,
        isEntry: n.is_entry === 1,
        entryReasons: JSON.parse(n.entry_reasons_json) as string[],
      })),
      edges: edges.map((e) => ({
        source: e.source,
        target: e.target,
        importCount: e.import_count,
        line: e.line,
        typeOnly: e.type_only === 1,
      })),
      cycles,
      totals: { nodes: allNodes.length, edges: allEdges.length },
      matched: { nodes: candidates.length, edges: matchedEdges.length },
      truncated: selected.length < candidates.length || edges.length < matchedEdges.length,
      limits: { maxNodes, maxEdges },
    };
  }

  /** Files within `depth` import steps of `focus`, following edges in both directions. */
  private neighbourhood(
    focus: string,
    edges: { source: string; target: string }[],
    depth: number,
  ): Set<string> {
    const adjacent = new Map<string, string[]>();
    const link = (a: string, b: string) => {
      const list = adjacent.get(a);
      if (list) list.push(b);
      else adjacent.set(a, [b]);
    };
    for (const e of edges) {
      link(e.source, e.target);
      link(e.target, e.source);
    }
    const seen = new Set([focus]);
    let frontier = [focus];
    for (let d = 0; d < depth && frontier.length > 0; d++) {
      const next: string[] = [];
      for (const node of frontier) {
        for (const other of adjacent.get(node) ?? []) {
          if (!seen.has(other)) {
            seen.add(other);
            next.push(other);
          }
        }
      }
      frontier = next;
    }
    return seen;
  }

  impact(id: string, target: string, maxDepth: number): ImpactResponse {
    this.requireReady(id);
    const exists = this.db
      .prepare('SELECT 1 FROM graph_nodes WHERE analysis_id = ? AND path = ?')
      .get(id, target);
    if (!exists)
      throw new HttpError(
        404,
        'file_not_in_graph',
        'This file is not part of the dependency graph.',
      );
    const result = impactOf(target, this.edges(id), maxDepth);
    return {
      note: STATIC_RELATIONSHIPS_NOTE,
      target,
      maxDepth,
      affected: result.affected,
      moreBeyondMaxDepth: result.moreBeyondMaxDepth,
    };
  }

  architecture(id: string): ArchitectureResponse {
    this.requireReady(id);
    return { note: STATIC_RELATIONSHIPS_NOTE, ...this.architectureData(id) };
  }

  endpoints(id: string): EndpointsResponse {
    this.requireReady(id);
    return {
      note: STATIC_RELATIONSHIPS_NOTE,
      endpoints: this.db
        .prepare(
          'SELECT method, route, path, line, framework, handler FROM endpoints WHERE analysis_id = ? ORDER BY path, line, method',
        )
        .all(id) as EndpointsResponse['endpoints'],
    };
  }

  search(
    id: string,
    query: { q: string; mode: 'all' | 'path' | 'content'; limit: number },
  ): SearchResponse {
    this.requireReady(id);
    const raw = query.q.trim();
    const languageOf = new Map(
      (
        this.db.prepare('SELECT path, language FROM files WHERE analysis_id = ?').all(id) as {
          path: string;
          language: string | null;
        }[]
      ).map((r) => [r.path, r.language]),
    );

    const pathMatches =
      query.mode === 'content' || raw === ''
        ? []
        : (
            this.db
              .prepare(
                `SELECT path FROM files WHERE analysis_id = ? AND path LIKE ? ESCAPE '\\' ORDER BY LENGTH(path), path LIMIT ?`,
              )
              .all(id, `%${escapeLike(raw)}%`, query.limit) as { path: string }[]
          ).map((r) => ({ path: r.path, language: languageOf.get(r.path) ?? null }));

    let message: string | null = null;
    let contentMatches: SearchResponse['contentMatches'] = [];
    if (query.mode !== 'path') {
      const terms = buildSearchTerms(raw);
      message = terms.message;
      if (terms.match) {
        const rows = this.db
          .prepare(
            `SELECT path, content, bm25(file_search) AS rank FROM file_search WHERE file_search MATCH ? AND analysis_id = ? ORDER BY rank LIMIT ?`,
          )
          .all(terms.match, id, query.limit) as { path: string; content: string; rank: number }[];
        contentMatches = rows
          .map((r) => ({
            path: r.path,
            language: languageOf.get(r.path) ?? null,
            score: -r.rank,
            lines: matchingLines(r.content, terms.terms),
          }))
          .filter(
            (m) =>
              m.lines.length > 0 ||
              terms.terms.some((t) => m.path.toLowerCase().includes(t.toLowerCase())),
          );
      }
    }
    if (!message && pathMatches.length === 0 && contentMatches.length === 0)
      message = 'No matches.';
    return { query: raw, pathMatches, contentMatches, message };
  }
}
