import compression from 'compression';
import express, { type Express } from 'express';
import { pinoHttp } from 'pino-http';
import { AnalysisReadService } from './analyses/read-service.js';
import type { AnalysisService } from './analyses/service.js';
import { analysisReadRouter } from './http/analysis-read.js';
import { AskService } from './ask/ask-service.js';
import { interviewRouter } from './http/interview.js';
import { askRouter } from './http/ask.js';
import { askIndexRouter } from './http/ask-index.js';
import type { GenerationProvider } from './providers/generation.js';
import { createGenerationProvider, currentModelStatus } from './providers/index.js';
import type { ModelStatus } from '@onboarder/shared';
import type { Logger } from './logger.js';
import { GithubTokenStore } from './auth/github-tokens.js';
import { loadSecretKey } from './auth/secret-key.js';
import { AuthStore } from './auth/store.js';
import { accountRouter } from './http/account.js';
import { pullRequestRouter } from './http/pull-request.js';
import { createMailer, type Mailer } from './mail/mailer.js';
import { analysisAccess, authRouter, requireLogin, sessionUser } from './http/auth.js';
import { errorHandler, notFoundHandler } from './http/errors.js';
import { healthRouter, type HealthDeps } from './http/health.js';
import { repositoriesRouter } from './http/repositories.js';
import { cors, REDACTED_PATHS, requireApiKey } from './http/security.js';

export interface AppDeps extends HealthDeps {
  logger: Logger;
  analyses: AnalysisService;
  /** Defaults to the configured provider; tests inject a fake. */
  generation?: GenerationProvider;
  generationStatus?: () => ModelStatus;
  /** fetch used for GitHub sign-in and the GitHub API; tests inject a fake. */
  authFetch?: typeof fetch;
  /** Encrypted GitHub tokens (shared with the analysis pipeline for private clones). */
  githubTokens?: GithubTokenStore;
  /** Sends password reset emails; defaults to SMTP or the log, from config. */
  mailer?: Mailer;
}

/** Builds the Express app from explicit dependencies so tests can inject fakes. */
export function createApp(deps: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', deps.config.server.trustProxy); // real client IPs for rate limits behind a proxy
  app.use(
    pinoHttp({ logger: deps.logger, redact: { paths: REDACTED_PATHS, censor: '[Redacted]' } }),
  );
  app.use(cors(deps.config.server.corsOrigins));
  app.use(requireApiKey(deps.config.server.apiKey));
  app.use(
    compression({
      // Never compress Server-Sent Events: gzip buffers output, which would hold back streamed tokens.
      filter: (req, res) =>
        !req.path.endsWith('/stream') &&
        !String(res.getHeader('Content-Type') ?? '').startsWith('text/event-stream') &&
        compression.filter(req, res),
    }),
  );
  app.use(express.json({ limit: deps.config.server.bodyLimitBytes }));

  // Accounts: who is signed in, login required for /api, and each analysis only for its users.
  const auth = new AuthStore(deps.db);
  auth.deleteExpiredSessions();
  app.use(sessionUser(auth));
  const githubTokens =
    deps.githubTokens ?? new GithubTokenStore(deps.db, loadSecretKey(deps.config));
  app.use(
    authRouter({
      config: deps.config,
      store: auth,
      logger: deps.logger,
      mailer: deps.mailer ?? createMailer(deps.config, deps.logger),
      githubTokens,
      fetch: deps.authFetch,
    }),
  );
  app.use(requireLogin(deps.config));
  app.use(
    accountRouter({
      config: deps.config,
      db: deps.db,
      store: auth,
      githubTokens,
      logger: deps.logger,
      fetch: deps.authFetch,
    }),
  );
  app.use('/api/repositories/:id', analysisAccess(deps.config, auth));

  app.use(healthRouter(deps));
  app.use(
    repositoriesRouter(deps.analyses, {
      analyzePerHour: deps.config.limits.rateLimitAnalyzePerHour,
      auth,
      githubTokens,
      fetch: deps.authFetch,
    }),
  );
  const read = new AnalysisReadService(deps.db, deps.config);
  app.use(pullRequestRouter({ db: deps.db, read, githubTokens, fetch: deps.authFetch }));
  app.use(analysisReadRouter(read));
  app.use(askIndexRouter(deps.analyses));
  // One generation provider (one model worker) shared by Ask and the interview polish.
  const generation = deps.generation ?? createGenerationProvider(deps.config);
  const generationStatus =
    deps.generationStatus ?? (() => currentModelStatus(deps.config, 'generation'));
  const ask = new AskService({
    db: deps.db,
    config: deps.config,
    logger: deps.logger,
    analyses: deps.analyses,
    read,
    generation,
    generationStatus,
  });
  app.use(
    interviewRouter(read, {
      generation,
      generationStatus,
      timeoutMs: Math.min(20_000, deps.config.limits.generationTimeoutMs),
      polishPerMinute: Math.max(60, deps.config.limits.rateLimitAskPerMinute * 3),
    }),
  );
  app.use(
    askRouter(ask, { askPerMinute: deps.config.limits.rateLimitAskPerMinute, logger: deps.logger }),
  );

  app.use(notFoundHandler);
  app.use(errorHandler(deps.logger));
  return app;
}
