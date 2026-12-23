import fs from 'node:fs/promises';
import path from 'node:path';
import type { AnalysisError, AnalysisStage, ModelStatus } from '@onboarder/shared';
import { analyzeRepository } from '../analysis/analyzer.js';
import { copyLocalSource } from '../demo/demo.js';
import { runGraphingStage } from '../graph/stage.js';
import { runChunkingStage, runEmbeddingStage } from '../indexing/stage.js';
import type { EmbeddingProvider } from '../providers/embedding.js';
import type { Config } from '../config.js';
import type { Logger } from '../logger.js';
import { detectConfigFiles } from '../ingestion/config-detect.js';
import { removeDirectory, safeJoin } from '../ingestion/fs-utils.js';
import { CloneError, cloneRepository } from '../ingestion/git-clone.js';
import { parseManifest, type ParsedManifest } from '../ingestion/manifests.js';
import { scanRepository, type ScanResult } from '../ingestion/scanner.js';
import type { AnalysisStore, JobRow } from './store.js';

/** Where each stage starts on the overall 0..1 progress bar. */
export const STAGE_PROGRESS: Record<AnalysisStage, number> = {
  queued: 0,
  cloning: 0.02,
  scanning: 0.15,
  analyzing: 0.35,
  graphing: 0.55,
  chunking: 0.6,
  embedding: 0.7,
  ready: 1,
  failed: 0,
};

export interface PipelineDeps {
  config: Config;
  store: AnalysisStore;
  logger: Logger;
  clone?: typeof cloneRepository;
  scan?: typeof scanRepository;
  /** Maps a validated repository to the URL git clones. Tests point this at local fixtures. */
  cloneUrlFor?: (job: Pick<JobRow, 'repoUrl' | 'requestedRef'>) => string;
  allowedProtocols?: string[];
  embedding: EmbeddingProvider;
  /** Local folder to copy instead of cloning (the bundled demo); null means clone from GitHub. */
  localSourceFor?: (analysisId: string) => string | null;
  /** Checked when the embedding stage starts, since models can be downloaded while the API runs. */
  embeddingStatus: () => ModelStatus;
  /** The owner's GitHub token for a private analysis; null for public ones. */
  cloneTokenFor?: (analysisId: string) => string | null;
}

export class PipelineError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'PipelineError';
  }
}

/** Folder holding everything kept for one analysis (retained text etc.). */
export function analysisDataDir(config: Config, id: string): string {
  return safeJoin(config.paths.reposDir, id);
}

/**
 * Runs one analysis job end to end. The temporary clone lives only inside the `try` below and is
 * deleted in `finally`, whatever happens: success, a scan error, a timeout or cancellation.
 * The analyzed repository's code is only ever read, never executed.
 */
export async function runAnalysis(
  id: string,
  signal: AbortSignal,
  deps: PipelineDeps,
): Promise<void> {
  const { config, store, logger } = deps;
  const job = store.get(id);
  if (!job) throw new Error(`Unknown analysis ${id}`);
  const log = logger.child({ analysisId: id, repo: job.repoUrl });

  store.markStarted(id);
  let stage: AnalysisStage = 'cloning';
  const dataDir = analysisDataDir(config, id);
  const filesDir = path.join(dataDir, 'files');

  try {
    await removeDirectory(dataDir);
    await fs.mkdir(config.paths.tempDir, { recursive: true });
    const tempDir = await fs.mkdtemp(path.join(config.paths.tempDir, `clone-${id.slice(0, 8)}-`));
    const cloneDir = path.join(tempDir, 'repo');

    let scan: ScanResult;
    let manifests: ParsedManifest[];
    let commit: { resolvedRef: string | null; commitSha: string };
    try {
      store.setStage(id, 'cloning', STAGE_PROGRESS.cloning);
      log.info('cloning');
      const localSource = deps.localSourceFor?.(id) ?? null;
      const cloned = localSource
        ? await copyLocalSource(localSource, cloneDir)
        : await (deps.clone ?? cloneRepository)({
            gitBinary: config.gitBinary,
            url: deps.cloneUrlFor?.(job) ?? `${job.repoUrl}.git`,
            ref: job.requestedRef,
            destination: cloneDir,
            timeoutMs: config.limits.cloneTimeoutMs,
            maxBytes: config.limits.maxCloneBytes,
            allowedProtocols: deps.allowedProtocols ?? ['https'],
            signal,
            token: deps.cloneTokenFor?.(id) ?? null,
          });
      commit = { resolvedRef: cloned.resolvedRef, commitSha: cloned.commitSha };

      stage = 'scanning';
      store.setStage(id, 'scanning', STAGE_PROGRESS.scanning);
      log.info({ commit: cloned.commitSha, sizeBytes: cloned.sizeBytes }, 'scanning');
      const span = STAGE_PROGRESS.analyzing - STAGE_PROGRESS.scanning;
      scan = await (deps.scan ?? scanRepository)({
        root: cloneDir,
        retainDir: filesDir,
        signal,
        limits: {
          maxFiles: config.limits.maxFiles,
          maxFileBytes: config.limits.maxFileBytes,
          maxTotalScanBytes: config.limits.maxTotalScanBytes,
          maxRetainedTextBytes: config.limits.maxRetainedTextBytes,
          previewBytes: config.limits.previewBytes,
        },
        // File count is unknown up front, so approach the end of the stage asymptotically.
        onProgress: (seen) =>
          store.setProgress(id, STAGE_PROGRESS.scanning + span * (1 - 1 / (1 + seen / 500))),
      });
      manifests = await readManifests(scan, filesDir);
    } finally {
      await removeDirectory(tempDir);
    }

    const configs = detectConfigFiles(scan.files.map((file) => file.path));
    store.saveScan(id, commit, scan, manifests, configs);

    // Static code analysis works from the retained text; the clone is already gone.
    stage = 'analyzing';
    store.setStage(id, 'analyzing', STAGE_PROGRESS.analyzing);
    const analyzeSpan = STAGE_PROGRESS.graphing - STAGE_PROGRESS.analyzing;
    const output = await analyzeRepository({
      files: scan.files,
      omittedPaths: scan.omitted.filter((o) => !o.path.endsWith('/')).map((o) => o.path),
      readText: (file) => fs.readFile(safeJoin(filesDir, file), 'utf8'),
      manifests,
      signal,
      parseWorkers: config.limits.analyzeWorkers,
      onWorkerFallback: (error) =>
        log.warn({ err: error }, 'parser worker failed; parsing this batch on the main thread'),
      onProgress: (done, total) =>
        store.setProgress(
          id,
          STAGE_PROGRESS.analyzing + analyzeSpan * (total === 0 ? 1 : done / total),
        ),
    });
    store.saveCodeAnalysis(id, output);

    stage = 'graphing';
    store.setStage(id, 'graphing', STAGE_PROGRESS.graphing);
    const graph = await runGraphingStage(id, store, {
      scanFiles: scan.files,
      output,
      manifests,
      configs,
      readText: (file) => fs.readFile(safeJoin(filesDir, file), 'utf8'),
      signal,
    });
    log.info(graph, 'graph stored');

    // From here on the dashboard can read the analysis (see GRAPH_DATA_STAGE in shared).
    stage = 'chunking';
    store.setStage(id, 'chunking', STAGE_PROGRESS.chunking);
    const chunkSpan = STAGE_PROGRESS.embedding - STAGE_PROGRESS.chunking;
    const chunking = await runChunkingStage(id, store.db, {
      files: scan.files,
      readText: (file) => fs.readFile(safeJoin(filesDir, file), 'utf8'),
      maxChunks: config.limits.maxChunks,
      signal,
      onProgress: (done, total) =>
        store.setProgress(
          id,
          STAGE_PROGRESS.chunking + chunkSpan * (total === 0 ? 1 : done / total),
        ),
    });
    log.info(chunking, 'chunks stored');

    stage = 'embedding';
    store.setStage(id, 'embedding', STAGE_PROGRESS.embedding);
    const embedSpan = STAGE_PROGRESS.ready - STAGE_PROGRESS.embedding;
    const embedded = await runEmbeddingStage(id, store.db, {
      provider: deps.embedding,
      modelStatus: deps.embeddingStatus(),
      batchSize: config.limits.embeddingBatchSize,
      signal,
      onProgress: (done, total) =>
        store.setProgress(
          id,
          STAGE_PROGRESS.embedding + embedSpan * (total === 0 ? 1 : done / total),
        ),
    });
    if (embedded.state === 'ready') log.info(embedded, 'embeddings stored');
    else log.warn({ code: embedded.code }, embedded.message);

    store.markReady(id);
    log.info(
      {
        files: scan.stats.filesAnalyzed,
        omitted: scan.stats.filesOmitted,
        parsed: output.sources.length,
        symbolReferences: output.symbolReferences.length,
      },
      'analysis ready',
    );
  } catch (error) {
    const failure = toAnalysisError(error, stage, signal);
    log.warn({ code: failure.code, err: error }, `analysis failed: ${failure.message}`);
    store.markFailed(id, failure);
    await removeDirectory(dataDir).catch(() => {});
  }
}

/** Parses manifests from retained text, or from the preview when the whole file fits in it. */
async function readManifests(scan: ScanResult, filesDir: string): Promise<ParsedManifest[]> {
  const results: ParsedManifest[] = [];
  for (const file of scan.files) {
    if (file.kind !== 'manifest') continue;
    let text: string | null = null;
    if (file.textRetained) text = await fs.readFile(safeJoin(filesDir, file.path), 'utf8');
    else if (!file.previewTruncated) text = file.preview;
    const parsed = text === null ? null : parseManifest(file.path, text);
    if (parsed) results.push(parsed);
    else if (text === null) {
      const placeholder = parseManifest(file.path, '');
      if (placeholder)
        results.push({
          ...placeholder,
          error: 'Manifest text was not retained (size limit), so it was not parsed.',
        });
    }
  }
  return results;
}

export function toAnalysisError(
  error: unknown,
  stage: AnalysisStage,
  signal?: AbortSignal,
): AnalysisError {
  if (error instanceof CloneError || error instanceof PipelineError)
    return { code: error.code, message: error.message };
  if (signal?.aborted || (error instanceof Error && error.name === 'AbortError')) {
    return { code: 'cancelled', message: 'The analysis was stopped before it finished.' };
  }
  const detail = error instanceof Error ? error.message : String(error);
  return { code: `${stage}_failed`, message: `Unexpected error while ${stage}: ${detail}` };
}
