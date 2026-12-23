import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  parseGitHubUrl,
  validateRef,
  DEMO_ANALYSIS_ID,
  type AnalysisStatus,
  type AnalyzeRequest,
  type ModelStatus,
} from '@onboarder/shared';
import { DEMO_REPOSITORY, demoSourceExists, isDemo } from '../demo/demo.js';
import { HttpError } from '../http/errors.js';
import { IndexStore } from '../indexing/index-store.js';
import { Retriever } from '../indexing/retrieval.js';
import { runEmbeddingStage } from '../indexing/stage.js';
import type { EmbeddingProvider } from '../providers/embedding.js';
import { createEmbeddingProvider, currentModelStatus } from '../providers/index.js';
import { removeDirectory } from '../ingestion/fs-utils.js';
import { JobQueue } from './job-queue.js';
import { resolveRemoteCommit } from '../ingestion/git-clone.js';
import { runAnalysis, type PipelineDeps } from './pipeline.js';
import type { AnalysisStore } from './store.js';

export interface AnalysisServiceOptions extends Omit<
  PipelineDeps,
  'store' | 'embedding' | 'embeddingStatus'
> {
  store: AnalysisStore;
  gitAvailable: boolean;
  /** Defaults to the configured provider; tests inject fakes. */
  embedding?: EmbeddingProvider;
  embeddingStatus?: () => ModelStatus;
}

/** Submits, retries and reports analyses. Jobs run in the background, never inside a request. */
export class AnalysisService {
  readonly queue: JobQueue;
  /** Rebuilds Ask indexes of finished analyses (e.g. after the embedding model was downloaded). */
  readonly indexQueue: JobQueue;
  readonly retriever: Retriever;
  readonly indexes: IndexStore;
  readonly embedding: EmbeddingProvider;
  private readonly store: AnalysisStore;
  private readonly pipeline: PipelineDeps;

  constructor(private readonly options: AnalysisServiceOptions) {
    this.store = options.store;
    this.embedding = options.embedding ?? createEmbeddingProvider(options.config);
    const embeddingStatus =
      options.embeddingStatus ?? (() => currentModelStatus(options.config, 'embedding'));
    this.pipeline = {
      ...options,
      embedding: this.embedding,
      embeddingStatus,
      localSourceFor: (id) => (isDemo(id) ? options.config.paths.demoRepoDir : null),
    };
    this.indexes = new IndexStore(this.store.db);
    this.retriever = new Retriever(this.store.db, this.embedding);
    this.queue = new JobQueue(
      options.config.limits.maxConcurrentJobs,
      (id, signal) => runAnalysis(id, signal, this.pipeline),
      (id, error) => options.logger.error({ err: error, analysisId: id }, 'job runner crashed'),
    );
    this.indexQueue = new JobQueue(
      1,
      async (id, signal) => {
        const result = await runEmbeddingStage(id, this.store.db, {
          provider: this.embedding,
          modelStatus: embeddingStatus(),
          batchSize: options.config.limits.embeddingBatchSize,
          signal,
        });
        this.retriever.invalidate(id);
        options.logger.info({ analysisId: id, state: result.state }, 'ask index rebuilt');
      },
      (id, error) => options.logger.error({ err: error, analysisId: id }, 'index job crashed'),
    );
  }

  /** Ready analyses whose Ask index is unfinished or waited for a model that is now present. */
  resumeIndexing(): number {
    const status = this.pipeline.embeddingStatus();
    const ids = this.indexes.needsIndexing(status.present);
    for (const id of ids) this.indexQueue.enqueue(id);
    return ids.length;
  }

  /** `privateOwner`: the user a private repository's analysis belongs to. */
  submit(input: AnalyzeRequest, privateOwner: string | null = null): string {
    if (!this.options.gitAvailable) {
      throw new HttpError(
        503,
        'git_unavailable',
        'git is not available on the server, so new repositories cannot be analyzed.',
      );
    }
    const repo = parseGitHubUrl(input.url);
    const ref = input.ref && input.ref.trim() !== '' ? validateRef(input.ref) : null;
    const id = randomUUID();
    this.store.create(id, repo, ref, privateOwner);
    this.queue.enqueue(id);
    return id;
  }

  /**
   * Like submit, but first asks GitHub which commit the ref points to; if that exact commit was
   * already analyzed (and is ready), returns that analysis instead of repeating the work. Results
   * are deterministic per commit, so nothing is lost. When the lookup fails it just submits.
   */
  async submitOrReuse(
    input: AnalyzeRequest,
    privateRepo: { userId: string; token: string } | null = null,
  ): Promise<{ analysisId: string; reused: boolean }> {
    const owner = privateRepo?.userId ?? null;
    if (!this.options.gitAvailable) return { analysisId: this.submit(input, owner), reused: false };
    const repo = parseGitHubUrl(input.url);
    const ref = input.ref && input.ref.trim() !== '' ? validateRef(input.ref) : null;
    const { config } = this.options;
    const commit = await resolveRemoteCommit({
      gitBinary: config.gitBinary,
      url:
        this.options.cloneUrlFor?.({ repoUrl: repo.url, requestedRef: ref }) ?? `${repo.url}.git`,
      ref,
      timeoutMs: Math.min(15_000, config.limits.cloneTimeoutMs),
      allowedProtocols: this.options.allowedProtocols,
      token: privateRepo?.token ?? null,
    });
    const existing = commit ? this.store.findReadyByCommit(repo.url, commit, owner) : null;
    if (existing) return { analysisId: existing, reused: true };
    return { analysisId: this.submit(input, owner), reused: false };
  }

  /**
   * DEMO_MODE: makes sure the bundled demo analysis exists (fixed id, so its URL never changes).
   * It is analyzed from the local copy in the background on first start, or again if it failed.
   */
  async seedDemo(): Promise<'present' | 'queued' | 'missing_source'> {
    if (!(await demoSourceExists(this.options.config.paths.demoRepoDir))) return 'missing_source';
    const job = this.store.get(DEMO_ANALYSIS_ID);
    if (job && job.stage !== 'failed') {
      if (job.stage !== 'ready') this.queue.enqueue(DEMO_ANALYSIS_ID);
      return 'present';
    }
    if (job) this.store.resetForRetry(DEMO_ANALYSIS_ID);
    else this.store.create(DEMO_ANALYSIS_ID, DEMO_REPOSITORY, null);
    this.queue.enqueue(DEMO_ANALYSIS_ID);
    return 'queued';
  }

  retry(id: string): void {
    const job = this.store.get(id);
    if (!job) throw new HttpError(404, 'analysis_not_found', 'No analysis with this id.');
    if (job.stage !== 'failed') {
      throw new HttpError(
        409,
        'not_retryable',
        `Only failed analyses can be retried (this one is "${job.stage}").`,
      );
    }
    this.store.resetForRetry(id);
    this.queue.enqueue(id);
  }

  status(id: string): AnalysisStatus | null {
    const job = this.store.get(id);
    if (!job) return null;
    return {
      analysisId: job.analysisId,
      stage: job.stage,
      progress: job.progress,
      error: job.error,
      attempts: job.attempts,
      canRetry: job.stage === 'failed',
      updatedAt: job.updatedAt,
    };
  }

  /**
   * Called once at startup: deletes leftover temporary clones, re-queues jobs that never started and
   * marks jobs that were mid-run as failed (retryable), since their work was lost with the process.
   */
  async recover(): Promise<{ requeued: number; interrupted: number; reindexing: number }> {
    await removeDirectory(this.options.config.paths.tempDir);
    await fs.mkdir(this.options.config.paths.tempDir, { recursive: true });
    let requeued = 0;
    let interrupted = 0;
    for (const job of this.store.unfinished()) {
      if (job.stage === 'queued' && job.attempts === 0) {
        this.queue.enqueue(job.analysisId);
        requeued++;
      } else {
        this.store.markFailed(job.analysisId, {
          code: 'interrupted',
          message: 'The server stopped while this analysis was running. Retry to run it again.',
        });
        await removeDirectory(path.join(this.options.config.paths.reposDir, job.analysisId)).catch(
          () => {},
        );
        interrupted++;
      }
    }
    const reindexing = this.resumeIndexing();
    return { requeued, interrupted, reindexing };
  }

  async shutdown(): Promise<void> {
    await Promise.all([this.queue.shutdown(), this.indexQueue.shutdown()]);
  }
}
