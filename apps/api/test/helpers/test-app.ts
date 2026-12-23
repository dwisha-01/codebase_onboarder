import fs from 'node:fs';
import type { GitStatus, ModelStatus } from '@onboarder/shared';
import { FakeGenerationProvider, type GenerationProvider } from '../../src/providers/generation.js';
import { AnalysisService } from '../../src/analyses/service.js';
import { AnalysisStore } from '../../src/analyses/store.js';
import { GithubTokenStore } from '../../src/auth/github-tokens.js';
import { loadSecretKey } from '../../src/auth/secret-key.js';
import type { Mailer } from '../../src/mail/mailer.js';
import type { PipelineDeps } from '../../src/analyses/pipeline.js';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { hasFts5, openDatabase } from '../../src/db/database.js';
import { createLogger } from '../../src/logger.js';
import { makeTempDir } from './fixture-repo.js';

export interface TestContextOptions {
  env?: Record<string, string>;
  git?: GitStatus;
  clone?: PipelineDeps['clone'];
  scan?: PipelineDeps['scan'];
  cloneUrlFor?: PipelineDeps['cloneUrlFor'];
  embedding?: PipelineDeps['embedding'];
  embeddingStatus?: PipelineDeps['embeddingStatus'];
  generation?: GenerationProvider;
  generationStatus?: () => ModelStatus;
  authFetch?: typeof fetch;
  mailer?: Mailer;
}

/** A fully wired app on a temp DATA_DIR and an in-memory database, with fake model providers. */
export function createTestContext(options: TestContextOptions = {}) {
  const dataDir = makeTempDir('onboarder-data-');
  const config = loadConfig({
    NODE_ENV: 'test',
    EMBEDDING_PROVIDER: 'fake',
    GENERATION_PROVIDER: 'fake',
    DATA_DIR: dataDir,
    // Most tests exercise one user's view; auth tests turn this on explicitly.
    AUTH_REQUIRED: 'false',
    ...options.env,
  });
  const db = openDatabase(':memory:');
  const logger = createLogger(config);
  const store = new AnalysisStore(db);
  const git = options.git ?? { ok: true, version: '2.43.0' };
  const githubTokens = new GithubTokenStore(db, loadSecretKey(config));
  const analyses = new AnalysisService({
    config,
    logger,
    store,
    cloneTokenFor: (id) => githubTokens.tokenForAnalysis(id),
    gitAvailable: git.ok,
    clone: options.clone,
    scan: options.scan,
    cloneUrlFor: options.cloneUrlFor,
    embedding: options.embedding,
    embeddingStatus: options.embeddingStatus,
    // Fixture repositories are cloned over the file:// protocol; production allows https only.
    allowedProtocols: options.cloneUrlFor ? ['file'] : undefined,
  });
  const app = createApp({
    config,
    db,
    fts5: hasFts5(db),
    git,
    logger,
    analyses,
    githubTokens,
    mailer: options.mailer,
    version: '0.1.0',
    startedAt: 1_000,
    generation: options.generation ?? new FakeGenerationProvider(),
    generationStatus: options.generationStatus,
    now: () => 6_000,
    authFetch: options.authFetch,
  });

  /** Entries left in the temp-clone folder (should always be empty between jobs). */
  const tempEntries = () =>
    fs.existsSync(config.paths.tempDir) ? fs.readdirSync(config.paths.tempDir) : [];

  const close = async () => {
    await analyses.shutdown();
    if (db.open) db.close();
  };

  return { config, db, store, analyses, githubTokens, app, dataDir, tempEntries, close };
}
