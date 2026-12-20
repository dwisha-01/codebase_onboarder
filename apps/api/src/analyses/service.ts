import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  parseGitHubUrl,
  validateRef,
  type AnalysisStatus,
  type AnalyzeRequest,
} from '@onboarder/shared';
import { HttpError } from '../http/errors.js';
import { removeDirectory } from '../ingestion/fs-utils.js';
import { JobQueue } from './job-queue.js';
import { runAnalysis, type PipelineDeps } from './pipeline.js';
import type { AnalysisStore } from './store.js';

export interface AnalysisServiceOptions extends Omit<PipelineDeps, 'store'> {
  store: AnalysisStore;
  gitAvailable: boolean;
}

/** Submits, retries and reports analyses. Jobs run in the background, never inside a request. */
export class AnalysisService {
  readonly queue: JobQueue;
  private readonly store: AnalysisStore;

  constructor(private readonly options: AnalysisServiceOptions) {
    this.store = options.store;
    this.queue = new JobQueue(
      options.config.limits.maxConcurrentJobs,
      (id, signal) => runAnalysis(id, signal, options),
      (id, error) => options.logger.error({ err: error, analysisId: id }, 'job runner crashed'),
    );
  }

  submit(input: AnalyzeRequest): string {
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
    this.store.create(id, repo, ref);
    this.queue.enqueue(id);
    return id;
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
  async recover(): Promise<{ requeued: number; interrupted: number }> {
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
    return { requeued, interrupted };
  }

  shutdown(): Promise<void> {
    return this.queue.shutdown();
  }
}
