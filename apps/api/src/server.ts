import fs from 'node:fs';
import { GithubTokenStore } from './auth/github-tokens.js';
import { loadSecretKey } from './auth/secret-key.js';
import { AnalysisService } from './analyses/service.js';
import { AnalysisStore } from './analyses/store.js';
import { createApp } from './app.js';
import { ConfigError, loadConfig, loadDotEnvFile } from './config.js';
import { hasFts5, openDatabase } from './db/database.js';
import { createLogger } from './logger.js';
import { modelStatus } from './models/model-files.js';
import { scheduleRetention } from './maintenance/retention.js';
import { createGenerationProvider } from './providers/index.js';
import { DEMO_ANALYSIS_ID } from '@onboarder/shared';
import { checkGit } from './system/git.js';
import packageJson from '../package.json' with { type: 'json' };

async function main(): Promise<void> {
  loadDotEnvFile();

  let config;
  try {
    config = loadConfig(process.env);
  } catch (error) {
    if (error instanceof ConfigError) {
      process.stderr.write(`${error.message}\n`);
      process.exit(1);
    }
    throw error;
  }

  const logger = createLogger(config);

  const git = await checkGit(config.gitBinary);
  if (!git.ok) {
    if (!config.demoMode) {
      logger.fatal(git.error ?? 'git check failed');
      process.exit(1);
    }
    logger.warn(
      `${git.error} (continuing because DEMO_MODE=true; analyzing new repositories is disabled)`,
    );
  } else {
    logger.info({ version: git.version }, 'git found');
  }

  fs.mkdirSync(config.paths.dataDir, { recursive: true });
  fs.accessSync(config.paths.dataDir, fs.constants.W_OK);
  const db = openDatabase(config.paths.databaseFile);
  const fts5 = hasFts5(db);
  logger.info({ dataDir: config.paths.dataDir, fts5 }, 'storage ready');
  if (!fts5) logger.error('SQLite was built without FTS5; code search will not work.');

  for (const role of ['embedding', 'generation'] as const) {
    const status = modelStatus(
      role,
      config.models[role],
      config.paths.modelCacheDir,
      config.platform,
    );
    if (status.present) {
      logger.info(
        { model: status.modelId, dtype: status.dtype, provider: status.provider },
        `${role} model present`,
      );
    } else {
      logger.warn(
        { model: status.modelId, dtype: status.dtype, missing: status.missingFiles },
        `${role} model missing. Fix: ${status.fixCommand}`,
      );
    }
  }

  const githubTokens = new GithubTokenStore(db, loadSecretKey(config));
  const analyses = new AnalysisService({
    config,
    logger,
    store: new AnalysisStore(db),
    gitAvailable: git.ok,
    cloneTokenFor: (id) => githubTokens.tokenForAnalysis(id),
  });
  const recovered = await analyses.recover();
  if (recovered.requeued || recovered.interrupted || recovered.reindexing) {
    logger.info(recovered, 'recovered unfinished analyses');
  }
  if (config.demoMode) {
    const demo = await analyses.seedDemo();
    if (demo === 'missing_source')
      logger.warn(
        { dir: config.paths.demoRepoDir },
        'DEMO_MODE: the bundled demo repository was not found',
      );
    else
      logger.info(
        { analysisId: DEMO_ANALYSIS_ID, state: demo },
        'DEMO_MODE: demo analysis available',
      );
  }
  const stopRetention = scheduleRetention({
    db,
    config,
    logger,
    days: config.limits.retentionDays,
    keep: [DEMO_ANALYSIS_ID],
  });

  const generation = createGenerationProvider(config);
  const app = createApp({
    generation,
    config,
    db,
    fts5,
    git,
    logger,
    analyses,
    githubTokens,
    version: packageJson.version,
    startedAt: Date.now(),
  });
  const server = app.listen(config.server.port, config.server.host, () => {
    logger.info(`API listening on http://${config.server.host}:${config.server.port}`);
  });

  const shutdown = (signal: string) => {
    logger.info({ signal }, 'shutting down');
    server.close(() => {
      stopRetention();
      void Promise.all([analyses.shutdown(), generation.dispose?.()]).finally(() => {
        db.close();
        process.exit(0);
      });
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((error: unknown) => {
  process.stderr.write(
    `Fatal startup error: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
  );
  process.exit(1);
});
