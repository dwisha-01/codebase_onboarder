import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  EXECUTION_FLOW_NOTE,
  graphDataAvailable,
  roleOf,
  STATIC_REFERENCES_NOTE,
  STATIC_RELATIONSHIPS_NOTE,
  type SetupGuideResponse,
  type InterviewResponse,
  SYMBOL_IMPACT_BLIND_SPOTS,
  type FileRole,
  type SymbolImpactResponse,
  type FileSymbolsResponse,
  type FlowResponse,
  type ModulesResponse,
  type ReportResponse,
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
import { flowFrom } from '../graph/flow.js';
import { impactOf } from '../graph/impact.js';
import { buildModules } from '../graph/modules.js';
import { symbolImpact, type SymbolRow } from '../graph/symbol-impact.js';
import { HttpError } from '../http/errors.js';
import { safeJoin } from '../ingestion/fs-utils.js';
import type { ParsedManifest } from '../ingestion/manifests.js';
import type { RunSignal } from '../analysis/run-signals.js';
import { buildReport, reportFilename } from '../report/report.js';
import { buildSetupGuide } from '../setup/setup-guide.js';
import { buildInterview, type InterviewInput } from '../interview/interview.js';
import { buildSearchTerms, escapeLike, matchingLines } from '../search/search.js';
import { analysisDataDir } from './pipeline.js';

export interface AnalysisRow {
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
const INTERNAL_IMPORTS_LIMIT = 5000;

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

  /**
   * 404 for unknown ids; 409 until scan, code-analysis and graph results are stored (from the
   * `chunking` stage on), and for failed analyses.
   */
  /** The analysis, or 404 / 409 when it doesn't exist or has no results yet. */
  requireReady(id: string): AnalysisRow {
    const row = this.analysisRow(id);
    if (!row) throw new HttpError(404, 'analysis_not_found', 'No analysis with this id.');
    if (!graphDataAvailable(row.stage)) {
      throw new HttpError(
        409,
        'analysis_not_ready',
        `This analysis is "${row.stage}", so its results are not available yet.`,
        { stage: row.stage },
      );
    }
    return row;
  }

  /** Newest analyses; with a user, only theirs, ordered by when they last submitted each. */
  recent(limit: number, userId?: string): AnalysisSummary[] {
    const columns =
      'a.id, a.repo_url, a.owner, a.name, a.requested_ref, a.resolved_ref, a.commit_sha, a.created_at, j.stage';
    const rows = (
      userId === undefined
        ? this.db
            .prepare(
              `SELECT ${columns} FROM analyses a JOIN jobs j ON j.analysis_id = a.id
                ORDER BY a.created_at DESC, a.id LIMIT ?`,
            )
            .all(limit)
        : this.db
            .prepare(
              `SELECT ${columns} FROM user_analyses ua
                 JOIN analyses a ON a.id = ua.analysis_id JOIN jobs j ON j.analysis_id = a.id
                WHERE ua.user_id = ? ORDER BY ua.created_at DESC, a.id LIMIT ?`,
            )
            .all(userId, limit)
    ) as AnalysisRow[];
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

  /** Per-file counts from `sql` (which must select `path` and `n` for one analysis). */
  private perPath(sql: string, id: string): Map<string, number> {
    const rows = this.db.prepare(sql).all(id) as { path: string; n: number }[];
    return new Map(rows.map((r) => [r.path, r.n]));
  }

  /**
   * Repository overview. With scope "app" (the default) the counts, languages and summary only cover
   * application source files (role "app": no tests, examples, docs or config); "all" covers every file.
   */
  overview(id: string, scope: 'app' | 'all' = 'app'): OverviewResponse {
    const row = this.requireReady(id);
    const architecture = this.architectureData(id);
    const allFiles = (
      this.db
        .prepare('SELECT path, kind, language, line_count FROM files WHERE analysis_id = ?')
        .all(id) as { path: string; kind: FileKind; language: string | null; line_count: number }[]
    ).map((f) => ({ ...f, role: roleOf(f.path, f.kind) }));
    const inScope = scope === 'app' ? allFiles.filter((f) => f.role === 'app') : allFiles;
    const scopePaths = new Set(inScope.map((f) => f.path));
    const sum = (byPath: Map<string, number>) => {
      let total = 0;
      for (const [p, n] of byPath) if (scopePaths.has(p)) total += n;
      return total;
    };

    const symbols = this.perPath(
      'SELECT path, COUNT(*) AS n FROM symbols WHERE analysis_id = ? GROUP BY path',
      id,
    );
    const exported = this.perPath(
      'SELECT path, COUNT(*) AS n FROM symbols WHERE analysis_id = ? AND exported = 1 GROUP BY path',
      id,
    );
    const endpoints = this.perPath(
      'SELECT path, COUNT(*) AS n FROM endpoints WHERE analysis_id = ? GROUP BY path',
      id,
    );
    const importsBy = (classification: string) =>
      this.perPath(
        `SELECT path, COUNT(*) AS n FROM imports WHERE analysis_id = ? AND classification = '${classification}' GROUP BY path`,
        id,
      );
    const internalImports = sum(importsBy('internal'));
    const thirdPartyImports = sum(importsBy('third_party'));
    const standardLibraryImports = sum(importsBy('standard_library'));
    const unknownImports = sum(importsBy('unknown'));
    const edges = this.db
      .prepare('SELECT source, target FROM graph_edges WHERE analysis_id = ?')
      .all(id) as { source: string; target: string }[];
    const cycles = (
      this.db.prepare('SELECT files_json FROM graph_cycles WHERE analysis_id = ?').all(id) as {
        files_json: string;
      }[]
    ).map((c) => JSON.parse(c.files_json) as string[]);

    const languageMap = new Map<string, { files: number; lines: number }>();
    for (const f of inScope) {
      if (f.kind !== 'source' || !f.language) continue;
      const entry = languageMap.get(f.language) ?? { files: 0, lines: 0 };
      entry.files++;
      entry.lines += f.line_count;
      languageMap.set(f.language, entry);
    }
    const languages = [...languageMap.entries()]
      .map(([language, v]) => ({ language, ...v }))
      .sort((a, b) => b.lines - a.lines || (a.language < b.language ? -1 : 1));

    const sourceInScope = inScope.filter((f) => f.kind === 'source');
    const entryPoints = architecture.entryPoints.filter(
      (e) => scope === 'all' || scopePaths.has(e.path),
    );
    const counts = {
      files: inScope.length,
      sourceFiles: sourceInScope.length,
      omittedFiles: (
        this.db
          .prepare(
            "SELECT COUNT(*) AS n FROM omitted_files WHERE analysis_id = ? AND reason <> 'ignored_directory'",
          )
          .get(id) as { n: number }
      ).n,
      lines: sourceInScope.reduce((total, f) => total + f.line_count, 0),
      symbols: sum(symbols),
      exportedSymbols: sum(exported),
      endpoints: sum(endpoints),
      imports: internalImports + thirdPartyImports + standardLibraryImports + unknownImports,
      internalImports,
      thirdPartyImports,
      standardLibraryImports,
      unknownImports,
      internalEdges: edges.filter((e) => scopePaths.has(e.source) && scopePaths.has(e.target))
        .length,
      cycles: cycles.filter((files) => files.some((f) => scopePaths.has(f))).length,
      entryPoints: entryPoints.length,
    };

    const primary = languages[0]?.language;
    const scopeNote =
      scope === 'app' ? ' of application code; tests, examples, docs and config excluded' : '';
    const summaryParts = [
      `${row.owner}/${row.name} is ${primary ? `mainly ${primary}` : 'a repository'} with ${counts.sourceFiles} source files (${counts.lines.toLocaleString('en-US')} lines${scopeNote})${languages.length > 1 ? ` in ${languages.length} languages` : ''}.`,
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
    if (entryPoints.length > 0)
      summaryParts.push(
        `Likely entry points: ${entryPoints
          .slice(0, 3)
          .map((e) => e.path)
          .join(', ')}.`,
      );

    const fanIn = new Map<string, number>();
    const fanOut = new Map<string, number>();
    for (const e of edges) {
      if (!scopePaths.has(e.source) || !scopePaths.has(e.target) || e.source === e.target) continue;
      fanIn.set(e.target, (fanIn.get(e.target) ?? 0) + 1);
      fanOut.set(e.source, (fanOut.get(e.source) ?? 0) + 1);
    }
    const mostConnected = [...fanIn.entries()]
      .map(([path, n]) => ({ path, fanIn: n, fanOut: fanOut.get(path) ?? 0 }))
      .sort((a, b) => b.fanIn - a.fanIn || b.fanOut - a.fanOut || (a.path < b.path ? -1 : 1))
      .slice(0, 5);
    const startEndpoints = (
      this.db
        .prepare(
          'SELECT method, route, path, line FROM endpoints WHERE analysis_id = ? ORDER BY path, line',
        )
        .all(id) as { method: string; route: string; path: string; line: number }[]
    )
      .filter((e) => scopePaths.has(e.path))
      .slice(0, 5);

    const kindCounts = new Map<FileKind, number>();
    for (const f of inScope) kindCounts.set(f.kind, (kindCounts.get(f.kind) ?? 0) + 1);
    const roleCounts = new Map<string, number>();
    for (const f of allFiles) roleCounts.set(f.role, (roleCounts.get(f.role) ?? 0) + 1);
    const stats = this.db
      .prepare('SELECT stats_json FROM scan_summaries WHERE analysis_id = ?')
      .get(id) as { stats_json: string } | undefined;
    const scanStats = stats
      ? (JSON.parse(stats.stats_json) as {
          truncatedBy: string | null;
          omittedByReason: Record<string, number>;
        })
      : null;

    return {
      note: STATIC_RELATIONSHIPS_NOTE,
      analysis: toSummary(row),
      scope,
      summary: summaryParts.join(' '),
      counts,
      filesByKind: [...kindCounts.entries()]
        .map(([kind, count]) => ({ kind, count }))
        .sort((a, b) => b.count - a.count || (a.kind < b.kind ? -1 : 1)),
      filesByRole: [...roleCounts.entries()]
        .map(([role, count]) => ({
          role: role as OverviewResponse['filesByRole'][number]['role'],
          count,
        }))
        .sort((a, b) => b.count - a.count || (a.role < b.role ? -1 : 1)),
      languages,
      technologies: architecture.technologies,
      entryPoints,
      startHere: { mostConnected, endpoints: startEndpoints },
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
        role: roleOf(f.path, f.kind),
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
    const internalImports = this.db
      .prepare(
        `SELECT path, line, specifier, resolved_path AS target, type_only AS typeOnly FROM imports
          WHERE analysis_id = ? AND classification = 'internal' AND resolved_path IS NOT NULL
          ORDER BY path, line LIMIT ?`,
      )
      .all(id, INTERNAL_IMPORTS_LIMIT + 1) as {
      path: string;
      line: number;
      specifier: string;
      target: string;
      typeOnly: number;
    }[];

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
      internalImports: internalImports
        .slice(0, INTERNAL_IMPORTS_LIMIT)
        .map((i) => ({ ...i, typeOnly: i.typeOnly === 1 })),
      internalImportsTruncated: internalImports.length > INTERNAL_IMPORTS_LIMIT,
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
      role?: FileRole;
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
    if (query.role) candidates = candidates.filter((n) => roleOf(n.path, n.kind) === query.role);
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
        role: roleOf(n.path, n.kind),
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

  private requireGraphNode(id: string, path: string): NodeRow {
    const node = this.db
      .prepare(
        'SELECT path, language, kind, directory, grp, layer, fan_in, fan_out, cycle_id, is_entry, entry_reasons_json FROM graph_nodes WHERE analysis_id = ? AND path = ?',
      )
      .get(id, path) as NodeRow | undefined;
    if (!node)
      throw new HttpError(
        404,
        'file_not_in_graph',
        'This file is not part of the dependency graph.',
      );
    return node;
  }

  flow(id: string, entry: string, depth: number, maxNodes: number): FlowResponse {
    this.requireReady(id);
    this.requireGraphNode(id, entry);
    const nodes = new Map(this.nodes(id).map((n) => [n.path, n]));
    const result = flowFrom(
      entry,
      this.edges(id).map((e) => ({
        source: e.source,
        target: e.target,
        line: e.line,
        importCount: e.import_count,
        typeOnly: e.type_only === 1,
      })),
      depth,
      maxNodes,
    );
    return {
      note: STATIC_RELATIONSHIPS_NOTE,
      flowNote: EXECUTION_FLOW_NOTE,
      entry,
      depth,
      entryPoints: [...nodes.values()]
        .filter((n) => n.is_entry === 1)
        .sort((a, b) => a.path.localeCompare(b.path))
        .map((n) => ({ path: n.path, reasons: JSON.parse(n.entry_reasons_json) as string[] })),
      nodes: [...result.depths.entries()].map(([path, d]) => {
        const node = nodes.get(path)!;
        return {
          path,
          depth: d,
          language: node.language,
          role: roleOf(path, node.kind),
          fanOut: node.fan_out,
          isEntry: node.is_entry === 1,
          unexplored: result.unexplored.get(path) ?? 0,
        };
      }),
      edges: result.edges,
      truncated: result.truncated,
    };
  }

  modules(
    id: string,
    level: number,
    role: FileRole | undefined,
    maxImportsPerEdge: number,
  ): ModulesResponse {
    this.requireReady(id);
    const nodes = this.nodes(id).filter((n) => !role || roleOf(n.path, n.kind) === role);
    const kept = new Set(nodes.map((n) => n.path));
    const imports = this.edges(id)
      .filter((e) => kept.has(e.source) && kept.has(e.target))
      .map((e) => ({
        source: e.source,
        target: e.target,
        line: e.line,
        typeOnly: e.type_only === 1,
      }));
    const { groups, edges } = buildModules(
      nodes.map((n) => ({
        path: n.path,
        language: n.language,
        fanIn: n.fan_in,
        fanOut: n.fan_out,
      })),
      imports,
      level,
      maxImportsPerEdge,
    );
    return {
      note: STATIC_RELATIONSHIPS_NOTE,
      level,
      groups,
      edges,
      totals: { files: nodes.length, edges: imports.length },
    };
  }

  private fileAnalysis(
    id: string,
    path: string,
  ): { language: string | null; parser: string | null } | undefined {
    return this.db
      .prepare('SELECT language, parser FROM file_analyses WHERE analysis_id = ? AND path = ?')
      .get(id, path) as { language: string | null; parser: string | null } | undefined;
  }

  /** Who uses one symbol, directly and through other symbols (see graph/symbol-impact.ts). */
  symbolImpact(id: string, path: string, symbol: string, maxDepth: number): SymbolImpactResponse {
    this.requireReady(id);
    const file = this.db
      .prepare('SELECT kind FROM files WHERE analysis_id = ? AND path = ?')
      .get(id, path);
    if (!file) throw new HttpError(404, 'file_not_found', 'This file is not part of the analysis.');
    const symbolRows = (
      this.db
        .prepare(
          'SELECT path, name, kind, start_line, end_line, exported, parent FROM symbols WHERE analysis_id = ?',
        )
        .all(id) as {
        path: string;
        name: string;
        kind: string;
        start_line: number;
        end_line: number;
        exported: number;
        parent: string | null;
      }[]
    ).map((r): SymbolRow => ({
      path: r.path,
      name: r.name,
      kind: r.kind,
      startLine: r.start_line,
      endLine: r.end_line,
      exported: r.exported === 1,
      parent: r.parent,
    }));
    // "Cls.method" selects a member; a plain name selects a top-level symbol first.
    const dot = symbol.lastIndexOf('.');
    const inFile = symbolRows
      .filter((s) => s.path === path)
      .sort((a, b) => a.startLine - b.startLine);
    const target =
      inFile.find((s) => s.parent === null && s.name === symbol) ??
      (dot > 0
        ? inFile.find((s) => s.parent === symbol.slice(0, dot) && s.name === symbol.slice(dot + 1))
        : undefined) ??
      inFile.find((s) => s.name === symbol);
    if (!target)
      throw new HttpError(404, 'symbol_not_found', `No symbol "${symbol}" is declared in ${path}.`);

    const analysis = this.fileAnalysis(id, path);
    const base = {
      note: STATIC_REFERENCES_NOTE,
      target: {
        path,
        symbol: target.parent ? `${target.parent}.${target.name}` : target.name,
        kind: target.kind,
        startLine: target.startLine,
        endLine: target.endLine,
        exported: target.exported,
        language: analysis?.language ?? null,
        parser: analysis?.parser ?? null,
      },
      maxDepth,
      blindSpots: [...SYMBOL_IMPACT_BLIND_SPOTS],
    };
    if (!hasSymbolSupport(analysis?.parser ?? null)) {
      return {
        ...base,
        support: 'file_only',
        unsupportedReason: `Symbol-level impact is not available for ${analysis?.language ?? 'this language'}: it only gets lexical parsing, which finds declarations and imports but not where names are used. File-level impact (which files import this one) is available.`,
        references: [],
        reexportedBy: [],
        dependents: [],
        edges: [],
        moreBeyondMaxDepth: false,
        truncated: false,
        safety: null,
      };
    }

    const nodes = this.nodes(id);
    const files = new Map(
      (
        this.db.prepare('SELECT path, kind FROM files WHERE analysis_id = ?').all(id) as {
          path: string;
          kind: string;
        }[]
      ).map((f) => [f.path, { kind: f.kind, isEntry: false, entryReasons: [] as string[] }]),
    );
    for (const n of nodes) {
      const info = files.get(n.path);
      if (info && n.is_entry === 1) {
        info.isEntry = true;
        info.entryReasons = JSON.parse(n.entry_reasons_json) as string[];
      }
    }
    const result = symbolImpact({
      target,
      symbols: symbolRows,
      crossFileRefs: this.db
        .prepare(
          `SELECT source_file AS sourceFile, source_line AS sourceLine, local_name AS localName, member,
                  target_file AS targetFile, target_symbol AS targetSymbol
             FROM symbol_references
            WHERE analysis_id = ? AND target_file IS NOT NULL AND target_symbol IS NOT NULL`,
        )
        .all(id) as Parameters<typeof symbolImpact>[0]['crossFileRefs'],
      localRefs: this.db
        .prepare(
          `SELECT path, name, line FROM identifier_references WHERE analysis_id = ? AND binding = 'local'`,
        )
        .all(id) as Parameters<typeof symbolImpact>[0]['localRefs'],
      endpoints: this.db
        .prepare('SELECT path, line, method, route, handler FROM endpoints WHERE analysis_id = ?')
        .all(id) as Parameters<typeof symbolImpact>[0]['endpoints'],
      files,
      maxDepth,
    });
    return {
      ...base,
      support: 'symbol',
      unsupportedReason: null,
      reexportedBy: this.reexportersOf(id, path, target.parent ? null : target.name),
      ...result,
    };
  }

  /** Files that re-export `name` from `path` by name or with `export *` (barrels). */
  private reexportersOf(
    id: string,
    path: string,
    name: string | null,
  ): { path: string; line: number }[] {
    if (!name) return [];
    return this.db
      .prepare(
        `SELECT DISTINCT i.path AS path, i.line AS line FROM imports i
           JOIN import_bindings b ON b.import_id = i.id
          WHERE i.analysis_id = ? AND i.kind = 'reexport' AND i.resolved_path = ?
            AND (b.imported_name = ? OR b.imported_name = '*')
          ORDER BY i.path, i.line`,
      )
      .all(id, path, name) as { path: string; line: number }[];
  }

  fileSymbols(id: string, path: string): FileSymbolsResponse {
    this.requireReady(id);
    const file = this.db
      .prepare('SELECT 1 FROM files WHERE analysis_id = ? AND path = ?')
      .get(id, path);
    if (!file) throw new HttpError(404, 'file_not_found', 'This file is not part of the analysis.');
    const rows = this.db
      .prepare(
        'SELECT name, kind, start_line, end_line, exported, parent FROM symbols WHERE analysis_id = ? AND path = ? ORDER BY start_line, name',
      )
      .all(id, path) as {
      name: string;
      kind: string;
      start_line: number;
      end_line: number;
      exported: number;
      parent: string | null;
    }[];
    const analysis = this.fileAnalysis(id, path);
    return {
      path,
      language: analysis?.language ?? null,
      parser: analysis?.parser ?? null,
      symbolImpact: hasSymbolSupport(analysis?.parser ?? null),
      symbols: rows.map((r) => ({
        name: r.name,
        kind: r.kind,
        startLine: r.start_line,
        endLine: r.end_line,
        exported: r.exported === 1,
        parent: r.parent,
      })),
    };
  }

  /** Retained text of files, read with the same containment checks as the file endpoint. */
  private retainedReader(id: string, retained: Set<string>): (filePath: string) => string | null {
    const filesDir = path.join(analysisDataDir(this.config, id), 'files');
    let realBase: string | null = null;
    const cache = new Map<string, string | null>();
    return (filePath) => {
      if (cache.has(filePath)) return cache.get(filePath)!;
      let text: string | null = null;
      if (retained.has(filePath)) {
        try {
          realBase ??= fsSync.realpathSync(filesDir);
          const target = safeJoin(filesDir, filePath);
          const stat = fsSync.lstatSync(target);
          if (stat.isFile() && fsSync.realpathSync(target).startsWith(realBase + path.sep))
            text = fsSync.readFileSync(target, 'utf8');
        } catch {
          text = null;
        }
      }
      cache.set(filePath, text);
      return text;
    };
  }

  /** Interview questions and talking points from stored evidence (see interview/interview.ts). */
  interview(id: string): InterviewResponse {
    const row = this.requireReady(id);
    const files = this.db
      .prepare(
        'SELECT path, kind, language, line_count, text_retained FROM files WHERE analysis_id = ?',
      )
      .all(id) as {
      path: string;
      kind: string;
      language: string | null;
      line_count: number | null;
      text_retained: number;
    }[];
    const retained = new Set(files.filter((f) => f.text_retained === 1).map((f) => f.path));
    const exported = this.db.prepare(
      `SELECT name, kind, start_line AS line FROM symbols
        WHERE analysis_id = ? AND path = ? AND exported = 1 AND parent IS NULL ORDER BY start_line`,
    );
    return buildInterview({
      repository: { owner: row.owner, name: row.name, url: row.repo_url },
      overview: this.overview(id, 'app'),
      layers: this.architecture(id).layers,
      endpoints: this.db
        .prepare(
          'SELECT path, line, method, route, framework, handler FROM endpoints WHERE analysis_id = ? ORDER BY path, line',
        )
        .all(id) as InterviewInput['endpoints'],
      nodes: this.nodes(id).map((n) => ({
        path: n.path,
        fanIn: n.fan_in,
        fanOut: n.fan_out,
        isEntry: n.is_entry === 1,
        entryReasons: JSON.parse(n.entry_reasons_json) as string[],
      })),
      edges: (
        this.db
          .prepare(
            'SELECT source, target, line, type_only FROM graph_edges WHERE analysis_id = ? ORDER BY source, target',
          )
          .all(id) as { source: string; target: string; line: number; type_only: number }[]
      ).map((e) => ({
        source: e.source,
        target: e.target,
        line: e.line,
        typeOnly: e.type_only === 1,
      })),
      cycles: (
        this.db
          .prepare(
            'SELECT cycle_id, files_json FROM graph_cycles WHERE analysis_id = ? ORDER BY cycle_id',
          )
          .all(id) as { cycle_id: number; files_json: string }[]
      ).map((c) => ({ id: c.cycle_id, files: JSON.parse(c.files_json) as string[] })),
      files: files.map((f) => ({
        path: f.path,
        kind: f.kind,
        language: f.language,
        lineCount: f.line_count,
      })),
      exportedSymbols: (filePath) =>
        exported.all(id, filePath) as { name: string; kind: string; line: number }[],
      configs: this.db
        .prepare(
          'SELECT path, category, tool FROM config_files WHERE analysis_id = ? ORDER BY path',
        )
        .all(id) as InterviewInput['configs'],
      parseFailures: this.db
        .prepare(
          "SELECT path, CASE status WHEN 'partial' THEN 'syntax errors' ELSE 'parser error' END AS status FROM file_analyses WHERE analysis_id = ? AND status IN ('partial', 'error') ORDER BY path",
        )
        .all(id) as InterviewInput['parseFailures'],
      setup: this.setupGuide(id),
      readText: this.retainedReader(id, retained),
    });
  }

  /** "Get it running" guide built from the stored analysis; nothing is run (see setup/setup-guide.ts). */
  setupGuide(id: string): SetupGuideResponse {
    const row = this.requireReady(id);
    const files = this.db
      .prepare('SELECT path, kind, language, text_retained FROM files WHERE analysis_id = ?')
      .all(id) as { path: string; kind: string; language: string | null; text_retained: number }[];
    const retained = new Set(files.filter((f) => f.text_retained === 1).map((f) => f.path));
    const omittedPaths = (
      this.db.prepare('SELECT path FROM omitted_files WHERE analysis_id = ?').all(id) as {
        path: string;
      }[]
    ).map((r) => r.path);
    const manifests = (
      this.db
        .prepare('SELECT path, ecosystem, data_json, error FROM manifests WHERE analysis_id = ?')
        .all(id) as { path: string; ecosystem: string; data_json: string; error: string | null }[]
    ).map(
      (m) =>
        ({
          path: m.path,
          ecosystem: m.ecosystem,
          error: m.error,
          packageName: null,
          dependencies: [],
          scripts: [],
          workspaces: [],
          ...(JSON.parse(m.data_json) as object),
        }) as ParsedManifest,
    );
    const signals = this.db
      .prepare('SELECT kind, name, value, path, line FROM run_signals WHERE analysis_id = ?')
      .all(id) as RunSignal[];

    const readText = this.retainedReader(id, retained);
    return buildSetupGuide({
      repository: { owner: row.owner, name: row.name, url: row.repo_url },
      files: files.map((f) => ({ path: f.path, kind: f.kind, language: f.language })),
      omittedPaths,
      manifests,
      signals,
      readText,
    });
  }

  report(id: string, now: Date = new Date()): ReportResponse {
    this.requireReady(id);
    const overview = this.overview(id, 'all');
    const topFanIn = this.nodes(id)
      .filter((n) => n.fan_in > 0)
      .sort((a, b) => b.fan_in - a.fan_in || a.path.localeCompare(b.path))
      .slice(0, 15)
      .map((n) => ({ path: n.path, fanIn: n.fan_in, fanOut: n.fan_out }));
    const cycles = (
      this.db
        .prepare(
          'SELECT cycle_id, size, files_json FROM graph_cycles WHERE analysis_id = ? ORDER BY cycle_id',
        )
        .all(id) as { cycle_id: number; size: number; files_json: string }[]
    ).map((c) => ({ id: c.cycle_id, size: c.size, files: JSON.parse(c.files_json) as string[] }));
    const parseFailures = this.db
      .prepare(
        "SELECT path, CASE status WHEN 'partial' THEN 'syntax errors' ELSE 'parser error' END AS status FROM file_analyses WHERE analysis_id = ? AND status IN ('partial', 'error') ORDER BY path",
      )
      .all(id) as { path: string; status: string }[];
    const generatedAt = now.toISOString();
    return {
      filename: reportFilename(overview.analysis.owner, overview.analysis.name),
      generatedAt,
      markdown: buildReport({
        overview,
        appOverview: this.overview(id, 'app'),
        architecture: this.architecture(id),
        dependencies: this.dependencies(id),
        endpoints: this.endpoints(id),
        topFanIn,
        cycles,
        parseFailures,
        generatedAt,
        setup: this.setupGuide(id),
      }),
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
    const fileInfo = new Map(
      (
        this.db.prepare('SELECT path, language, kind FROM files WHERE analysis_id = ?').all(id) as {
          path: string;
          language: string | null;
          kind: FileKind;
        }[]
      ).map((r) => [r.path, { language: r.language, role: roleOf(r.path, r.kind) }]),
    );
    const describe = (p: string) => fileInfo.get(p) ?? { language: null, role: 'other' as const };

    const pathMatches =
      query.mode === 'content' || raw === ''
        ? []
        : (
            this.db
              .prepare(
                `SELECT path FROM files WHERE analysis_id = ? AND path LIKE ? ESCAPE '\\' ORDER BY LENGTH(path), path LIMIT ?`,
              )
              .all(id, `%${escapeLike(raw)}%`, query.limit) as { path: string }[]
          ).map((r) => ({ path: r.path, ...describe(r.path) }));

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
            ...describe(r.path),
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

/** Parsers that record where names are used (lexical parsing only finds declarations and imports). */
function hasSymbolSupport(parser: string | null): boolean {
  return parser === 'typescript' || parser === 'tree-sitter';
}
