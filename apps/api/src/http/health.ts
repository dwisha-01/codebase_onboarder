import { Router } from 'express';
import {
  apiContract,
  type GitStatus,
  type HealthResponse,
  type StorageStatus,
} from '@onboarder/shared';
import type { Config } from '../config.js';
import { sqliteVersion, type Db } from '../db/database.js';
import { modelStatus } from '../models/model-files.js';
import { registerRoute } from './route.js';

export interface HealthDeps {
  config: Config;
  db: Db;
  fts5: boolean;
  git: GitStatus;
  version: string;
  startedAt: number;
  now?: () => number;
}

export function storageStatus(deps: Pick<HealthDeps, 'config' | 'db' | 'fts5'>): StorageStatus {
  try {
    return {
      ok: deps.fts5,
      dataDir: deps.config.paths.dataDir,
      sqliteVersion: sqliteVersion(deps.db),
      fts5: deps.fts5,
      error: deps.fts5 ? null : 'This SQLite build has no FTS5 support; code search cannot work.',
    };
  } catch (error) {
    return {
      ok: false,
      dataDir: deps.config.paths.dataDir,
      sqliteVersion: null,
      fts5: deps.fts5,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export function healthRouter(deps: HealthDeps): Router {
  const router = Router();
  const now = deps.now ?? Date.now;

  registerRoute(router, apiContract.health, ({ setStatus }) => {
    const { config } = deps;
    const storage = storageStatus(deps);
    const models = {
      embedding: modelStatus(
        'embedding',
        config.models.embedding,
        config.paths.modelCacheDir,
        config.platform,
      ),
      generation: modelStatus(
        'generation',
        config.models.generation,
        config.paths.modelCacheDir,
        config.platform,
      ),
    };

    let status: HealthResponse['status'] = 'ok';
    if (!storage.ok) status = 'error';
    else if (
      !config.demoMode &&
      (!models.embedding.present || !models.generation.present || !deps.git.ok)
    ) {
      status = 'degraded';
    }
    if (status === 'error') setStatus(503);

    return {
      status,
      version: deps.version,
      uptimeSeconds: Math.max(0, (now() - deps.startedAt) / 1000),
      demoMode: config.demoMode,
      storage,
      git: deps.git,
      models,
    };
  });

  return router;
}
