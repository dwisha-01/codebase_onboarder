import type { AnalysisError, AnalysisStage, GitHubRepository } from '@onboarder/shared';
import type { Db } from '../db/database.js';
import type { ArchitectureResponse } from '@onboarder/shared';
import type { AnalysisOutput } from '../analysis/analyzer.js';
import type { GraphEdgeData, GraphNodeData } from '../graph/build.js';
import type { DetectedConfig } from '../ingestion/config-detect.js';
import type { ParsedManifest } from '../ingestion/manifests.js';
import type { ScanResult } from '../ingestion/scanner.js';

export interface JobRow {
  analysisId: string;
  repoUrl: string;
  owner: string;
  name: string;
  requestedRef: string | null;
  stage: AnalysisStage;
  progress: number;
  error: AnalysisError | null;
  attempts: number;
  updatedAt: string;
}

interface RawJobRow {
  analysis_id: string;
  repo_url: string;
  owner: string;
  name: string;
  requested_ref: string | null;
  stage: AnalysisStage;
  progress: number;
  error_code: string | null;
  error_message: string | null;
  attempts: number;
  updated_at: string;
}

export const TERMINAL_STAGES: ReadonlySet<AnalysisStage> = new Set(['ready', 'failed']);

export interface CloneInfo {
  resolvedRef: string | null;
  commitSha: string;
}

/** All SQL for analyses and jobs. Synchronous (better-sqlite3), so each call is atomic. */
export class AnalysisStore {
  constructor(
    readonly db: Db,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private timestamp(): string {
    return this.now().toISOString();
  }

  /** `ownerUserId` marks a private repository's analysis, which only that user may see or reuse. */
  create(
    id: string,
    repo: GitHubRepository,
    requestedRef: string | null,
    ownerUserId: string | null = null,
  ): void {
    const ts = this.timestamp();
    this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO analyses (id, repo_url, owner, name, requested_ref, created_at, is_private, owner_user_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          repo.url,
          repo.owner,
          repo.name,
          requestedRef,
          ts,
          ownerUserId ? 1 : 0,
          ownerUserId,
        );
      this.db
        .prepare(
          `INSERT INTO jobs (analysis_id, stage, progress, attempts, updated_at) VALUES (?, 'queued', 0, 0, ?)`,
        )
        .run(id, ts);
    })();
  }

  get(id: string): JobRow | null {
    const row = this.db
      .prepare(
        `SELECT j.analysis_id, a.repo_url, a.owner, a.name, a.requested_ref, j.stage, j.progress,
                j.error_code, j.error_message, j.attempts, j.updated_at
           FROM jobs j JOIN analyses a ON a.id = j.analysis_id
          WHERE j.analysis_id = ?`,
      )
      .get(id) as RawJobRow | undefined;
    return row ? toJobRow(row) : null;
  }

  /** The newest ready analysis of this repository at exactly this commit, if any. */
  /**
   * A finished analysis of this commit to reuse. Public analyses are shared; a private one only
   * with its owner (`privateOwner`), and never offered for a public request.
   */
  findReadyByCommit(
    repoUrl: string,
    commitSha: string,
    privateOwner: string | null = null,
  ): string | null {
    const row = this.db
      .prepare(
        `SELECT a.id FROM analyses a JOIN jobs j ON j.analysis_id = a.id
          WHERE a.repo_url = ? AND a.commit_sha = ? AND j.stage = 'ready'
            AND ${privateOwner ? 'a.is_private = 1 AND a.owner_user_id = ?' : 'a.is_private = 0'}
          ORDER BY a.created_at DESC LIMIT 1`,
      )
      .get(...(privateOwner ? [repoUrl, commitSha, privateOwner] : [repoUrl, commitSha])) as
      { id: string } | undefined;
    return row?.id ?? null;
  }

  /** Jobs that were not finished when the process stopped. */
  unfinished(): JobRow[] {
    const rows = this.db
      .prepare(
        `SELECT j.analysis_id, a.repo_url, a.owner, a.name, a.requested_ref, j.stage, j.progress,
                j.error_code, j.error_message, j.attempts, j.updated_at
           FROM jobs j JOIN analyses a ON a.id = j.analysis_id
          WHERE j.stage NOT IN ('ready', 'failed')
          ORDER BY a.created_at`,
      )
      .all() as RawJobRow[];
    return rows.map(toJobRow);
  }

  markStarted(id: string): void {
    const ts = this.timestamp();
    this.db
      .prepare(
        `UPDATE jobs SET attempts = attempts + 1, started_at = ?, finished_at = NULL, error_code = NULL,
                error_message = NULL, updated_at = ? WHERE analysis_id = ?`,
      )
      .run(ts, ts, id);
  }

  setStage(id: string, stage: AnalysisStage, progress: number): void {
    this.db
      .prepare(`UPDATE jobs SET stage = ?, progress = ?, updated_at = ? WHERE analysis_id = ?`)
      .run(stage, clamp(progress), this.timestamp(), id);
  }

  setProgress(id: string, progress: number): void {
    this.db
      .prepare(`UPDATE jobs SET progress = ?, updated_at = ? WHERE analysis_id = ?`)
      .run(clamp(progress), this.timestamp(), id);
  }

  markReady(id: string): void {
    const ts = this.timestamp();
    this.db
      .prepare(
        `UPDATE jobs SET stage = 'ready', progress = 1, finished_at = ?, updated_at = ? WHERE analysis_id = ?`,
      )
      .run(ts, ts, id);
  }

  markFailed(id: string, error: AnalysisError): void {
    const ts = this.timestamp();
    this.db
      .prepare(
        `UPDATE jobs SET stage = 'failed', error_code = ?, error_message = ?, finished_at = ?, updated_at = ?
          WHERE analysis_id = ?`,
      )
      .run(error.code, error.message, ts, ts, id);
  }

  /** Back to queued with a clean slate; attempts are kept so retries stay visible. */
  resetForRetry(id: string): void {
    this.db.transaction(() => {
      this.deleteScanData(id);
      this.db
        .prepare(
          `UPDATE jobs SET stage = 'queued', progress = 0, error_code = NULL, error_message = NULL,
                  started_at = NULL, finished_at = NULL, updated_at = ? WHERE analysis_id = ?`,
        )
        .run(this.timestamp(), id);
    })();
  }

  deleteScanData(id: string): void {
    this.deleteCodeAnalysis(id);
    for (const table of ['files', 'omitted_files', 'scan_summaries', 'manifests', 'config_files']) {
      this.db.prepare(`DELETE FROM ${table} WHERE analysis_id = ?`).run(id);
    }
  }

  deleteCodeAnalysis(id: string): void {
    // import_bindings rows go with their imports (ON DELETE CASCADE).
    for (const table of [
      'file_analyses',
      'symbols',
      'imports',
      'identifier_references',
      'symbol_references',
      'endpoints',
      'run_signals',
    ]) {
      this.db.prepare(`DELETE FROM ${table} WHERE analysis_id = ?`).run(id);
    }
    this.deleteGraph(id);
  }

  deleteGraph(id: string): void {
    for (const table of [
      'graph_nodes',
      'graph_edges',
      'graph_cycles',
      'architecture',
      'file_search',
      'chunk_search',
      'chunks',
      'ask_index',
    ]) {
      this.db.prepare(`DELETE FROM ${table} WHERE analysis_id = ?`).run(id);
    }
  }

  /** Stores the dependency graph, metrics, cycles, entry points and architecture in one transaction. */
  saveGraph(
    id: string,
    graph: {
      nodes: (GraphNodeData & { group: string; layer: string | null; entryReasons: string[] })[];
      edges: GraphEdgeData[];
      cycles: string[][];
      architecture: Omit<ArchitectureResponse, 'note'>;
    },
  ): void {
    const insertNode = this.db.prepare(
      `INSERT INTO graph_nodes (analysis_id, path, language, kind, directory, grp, layer, fan_in, fan_out, cycle_id, is_entry, entry_reasons_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertEdge = this.db.prepare(
      `INSERT INTO graph_edges (analysis_id, source, target, import_count, line, type_only) VALUES (?, ?, ?, ?, ?, ?)`,
    );
    const insertCycle = this.db.prepare(
      `INSERT INTO graph_cycles (analysis_id, cycle_id, size, files_json) VALUES (?, ?, ?, ?)`,
    );
    this.db.transaction(() => {
      for (const table of ['graph_nodes', 'graph_edges', 'graph_cycles', 'architecture']) {
        this.db.prepare(`DELETE FROM ${table} WHERE analysis_id = ?`).run(id);
      }
      for (const n of graph.nodes) {
        insertNode.run(
          id,
          n.path,
          n.language,
          n.kind,
          n.directory,
          n.group,
          n.layer,
          n.fanIn,
          n.fanOut,
          n.cycleId,
          n.entryReasons.length > 0 ? 1 : 0,
          JSON.stringify(n.entryReasons),
        );
      }
      for (const e of graph.edges)
        insertEdge.run(id, e.source, e.target, e.importCount, e.line, e.typeOnly ? 1 : 0);
      graph.cycles.forEach((files, index) =>
        insertCycle.run(id, index + 1, files.length, JSON.stringify(files)),
      );
      this.db
        .prepare(`INSERT INTO architecture (analysis_id, data_json) VALUES (?, ?)`)
        .run(id, JSON.stringify(graph.architecture));
    })();
  }

  /** Replaces the search index rows of an analysis. */
  saveSearchIndex(id: string, documents: { path: string; content: string }[]): void {
    const insert = this.db.prepare(
      `INSERT INTO file_search (path, content, analysis_id) VALUES (?, ?, ?)`,
    );
    this.db.transaction(() => {
      this.db.prepare(`DELETE FROM file_search WHERE analysis_id = ?`).run(id);
      for (const doc of documents) insert.run(doc.path, doc.content, id);
    })();
  }

  /** Stores the code-analysis results of one analysis in a single transaction. */
  saveCodeAnalysis(id: string, output: AnalysisOutput): void {
    const insertStatus = this.db.prepare(
      `INSERT INTO file_analyses (analysis_id, path, language, parser, status, detail, package) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertSymbol = this.db.prepare(
      `INSERT INTO symbols (analysis_id, path, name, kind, start_line, end_line, exported, parent) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertImport = this.db.prepare(
      `INSERT INTO imports (analysis_id, path, line, specifier, kind, classification, resolved_path, package_name, reason, type_only)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertBinding = this.db.prepare(
      `INSERT INTO import_bindings (import_id, analysis_id, path, local_name, imported_name, binding_kind) VALUES (?, ?, ?, ?, ?, ?)`,
    );
    const insertReference = this.db.prepare(
      `INSERT INTO identifier_references (analysis_id, path, name, member, line, binding) VALUES (?, ?, ?, ?, ?, ?)`,
    );
    const insertSymbolReference = this.db.prepare(
      `INSERT INTO symbol_references (analysis_id, source_file, source_line, local_name, member, target_file, target_symbol, reason)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertEndpoint = this.db.prepare(
      `INSERT INTO endpoints (analysis_id, path, line, method, route, framework, handler) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertSignal = this.db.prepare(
      `INSERT INTO run_signals (analysis_id, kind, name, value, path, line) VALUES (?, ?, ?, ?, ?, ?)`,
    );

    this.db.transaction(() => {
      this.deleteCodeAnalysis(id);
      const packages = new Map(output.sources.map((s) => [s.path, s.parsed.packageName]));
      for (const f of output.fileStatus) {
        insertStatus.run(
          id,
          f.path,
          f.language,
          f.parser,
          f.status,
          f.detail,
          packages.get(f.path) ?? null,
        );
      }
      for (const source of output.sources) {
        const { path, parsed } = source;
        for (const s of parsed.symbols)
          insertSymbol.run(
            id,
            path,
            s.name,
            s.kind,
            s.startLine,
            s.endLine,
            s.exported ? 1 : 0,
            s.parent,
          );
        for (const decl of source.imports) {
          const r = decl.resolved;
          const importId = insertImport.run(
            id,
            path,
            decl.line,
            decl.specifier,
            decl.kind,
            r.classification,
            r.resolvedPath,
            r.packageName,
            r.reason,
            decl.typeOnly ? 1 : 0,
          ).lastInsertRowid;
          for (const b of decl.bindings)
            insertBinding.run(importId, id, path, b.local, b.imported, b.kind);
        }
        for (const ref of parsed.references)
          insertReference.run(id, path, ref.name, ref.member, ref.line, ref.binding);
        for (const e of parsed.endpoints)
          insertEndpoint.run(id, path, e.line, e.method, e.path, e.framework, e.handler);
      }
      for (const r of output.symbolReferences) {
        insertSymbolReference.run(
          id,
          r.sourceFile,
          r.sourceLine,
          r.localName,
          r.member,
          r.targetFile,
          r.targetSymbol,
          r.reason,
        );
      }
      for (const s of output.runSignals)
        insertSignal.run(id, s.kind, s.name, s.value, s.path, s.line);
    })();
  }

  saveScan(
    id: string,
    clone: CloneInfo,
    scan: ScanResult,
    manifests: ParsedManifest[],
    configs: DetectedConfig[],
  ): void {
    const insertFile = this.db.prepare(
      `INSERT INTO files (analysis_id, path, language, kind, size_bytes, line_count, sha256, preview,
                          preview_truncated, text_retained, text_omitted_reason)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertOmitted = this.db.prepare(
      `INSERT INTO omitted_files (analysis_id, path, reason, size_bytes) VALUES (?, ?, ?, ?)`,
    );
    const insertManifest = this.db.prepare(
      `INSERT INTO manifests (analysis_id, path, ecosystem, package_name, data_json, error) VALUES (?, ?, ?, ?, ?, ?)`,
    );
    const insertConfig = this.db.prepare(
      `INSERT INTO config_files (analysis_id, path, category, tool) VALUES (?, ?, ?, ?)`,
    );

    this.db.transaction(() => {
      this.deleteScanData(id);
      this.db
        .prepare(`UPDATE analyses SET resolved_ref = ?, commit_sha = ? WHERE id = ?`)
        .run(clone.resolvedRef, clone.commitSha, id);
      for (const f of scan.files) {
        insertFile.run(
          id,
          f.path,
          f.language,
          f.kind,
          f.sizeBytes,
          f.lineCount,
          f.sha256,
          f.preview,
          f.previewTruncated ? 1 : 0,
          f.textRetained ? 1 : 0,
          f.textOmittedReason,
        );
      }
      for (const o of scan.omitted) insertOmitted.run(id, o.path, o.reason, o.sizeBytes);
      this.db
        .prepare(`INSERT INTO scan_summaries (analysis_id, stats_json) VALUES (?, ?)`)
        .run(id, JSON.stringify(scan.stats));
      for (const m of manifests) {
        const { path, ecosystem, packageName, error, ...data } = m;
        insertManifest.run(id, path, ecosystem, packageName, JSON.stringify(data), error);
      }
      for (const c of configs) insertConfig.run(id, c.path, c.category, c.tool);
    })();
  }
}

function clamp(progress: number): number {
  return Math.min(1, Math.max(0, progress));
}

function toJobRow(row: RawJobRow): JobRow {
  return {
    analysisId: row.analysis_id,
    repoUrl: row.repo_url,
    owner: row.owner,
    name: row.name,
    requestedRef: row.requested_ref,
    stage: row.stage,
    progress: row.progress,
    error: row.error_code ? { code: row.error_code, message: row.error_message ?? '' } : null,
    attempts: row.attempts,
    updatedAt: row.updated_at,
  };
}
