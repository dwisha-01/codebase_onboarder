import fs from 'node:fs/promises';
import { analysisDataDir } from '../analyses/pipeline.js';
import type { Config } from '../config.js';
import type { Db } from '../db/database.js';
import { IndexStore } from '../indexing/index-store.js';
import type { Logger } from '../logger.js';

export interface RetentionOptions {
  db: Db;
  config: Config;
  logger?: Logger;
  /** Delete finished analyses created more than this many days ago. */
  days: number;
  now?: Date;
  dryRun?: boolean;
  /** Analyses that are never deleted (the bundled demo). */
  keep?: readonly string[];
}

export interface RetentionResult {
  cutoff: string;
  deleted: { id: string; repo: string; createdAt: string }[];
  /** Vectors no remaining chunk uses (shared cache, so pruned separately). */
  vectorsPruned: number;
  conversationsPurged: number;
  dryRun: boolean;
}

/**
 * Deletes finished (ready or failed) analyses older than `days`: database rows (chunks,
 * conversations and everything else cascade), both full-text indexes, retained files on disk,
 * then cached vectors that nothing refers to any more. Queued or running analyses are never
 * touched.
 */
export async function runRetention(options: RetentionOptions): Promise<RetentionResult> {
  const { db, config } = options;
  const now = options.now ?? new Date();
  const cutoff = new Date(now.getTime() - options.days * 86_400_000).toISOString();
  const keep = new Set(options.keep ?? []);
  const candidates = (
    db
      .prepare(
        `SELECT a.id, a.owner, a.name, a.created_at FROM analyses a JOIN jobs j ON j.analysis_id = a.id
         WHERE a.created_at < ? AND j.stage IN ('ready', 'failed') ORDER BY a.created_at`,
      )
      .all(cutoff) as { id: string; owner: string; name: string; created_at: string }[]
  ).filter((row) => !keep.has(row.id));

  const deleted = candidates.map((row) => ({
    id: row.id,
    repo: `${row.owner}/${row.name}`,
    createdAt: row.created_at,
  }));
  if (options.dryRun) {
    return { cutoff, deleted, vectorsPruned: 0, conversationsPurged: 0, dryRun: true };
  }

  for (const row of deleted) {
    await deleteAnalysis(db, config, row.id);
    options.logger?.info({ analysisId: row.id, repo: row.repo }, 'retention: analysis deleted');
  }
  const vectorsPruned = new IndexStore(db).pruneCache();
  const conversationsPurged = db
    .prepare('DELETE FROM conversations WHERE expires_at <= ?')
    .run(now.toISOString()).changes;
  return { cutoff, deleted, vectorsPruned, conversationsPurged, dryRun: false };
}

/** Removes one analysis: its rows (foreign keys cascade), search indexes and retained files. */
export async function deleteAnalysis(db: Db, config: Config, id: string): Promise<void> {
  db.transaction(() => {
    db.prepare('DELETE FROM file_search WHERE analysis_id = ?').run(id);
    db.prepare('DELETE FROM chunk_search WHERE analysis_id = ?').run(id);
    db.prepare('DELETE FROM analyses WHERE id = ?').run(id);
  })();
  await fs.rm(analysisDataDir(config, id), { recursive: true, force: true });
}

export const RETENTION_INTERVAL_MS = 24 * 60 * 60 * 1000;

/** Runs retention now and then once a day; the timer never keeps the process alive. */
export function scheduleRetention(options: Omit<RetentionOptions, 'now' | 'dryRun'>): () => void {
  const run = () => {
    runRetention(options).then(
      (result) => {
        if (result.deleted.length || result.vectorsPruned)
          options.logger?.info(
            {
              deleted: result.deleted.length,
              vectorsPruned: result.vectorsPruned,
              cutoff: result.cutoff,
            },
            'retention finished',
          );
      },
      (error: unknown) => options.logger?.error({ err: error }, 'retention failed'),
    );
  };
  run();
  const timer = setInterval(run, RETENTION_INTERVAL_MS);
  timer.unref();
  return () => clearInterval(timer);
}
