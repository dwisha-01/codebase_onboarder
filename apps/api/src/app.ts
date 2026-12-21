import express, { type Express } from 'express';
import { pinoHttp } from 'pino-http';
import { AnalysisReadService } from './analyses/read-service.js';
import type { AnalysisService } from './analyses/service.js';
import { analysisReadRouter } from './http/analysis-read.js';
import { askIndexRouter } from './http/ask-index.js';
import type { Logger } from './logger.js';
import { errorHandler, notFoundHandler } from './http/errors.js';
import { healthRouter, type HealthDeps } from './http/health.js';
import { repositoriesRouter } from './http/repositories.js';

export interface AppDeps extends HealthDeps {
  logger: Logger;
  analyses: AnalysisService;
}

/** Builds the Express app from explicit dependencies so tests can inject fakes. */
export function createApp(deps: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(pinoHttp({ logger: deps.logger }));
  app.use(express.json({ limit: deps.config.server.bodyLimitBytes }));

  app.use(healthRouter(deps));
  app.use(repositoriesRouter(deps.analyses));
  app.use(analysisReadRouter(new AnalysisReadService(deps.db, deps.config)));
  app.use(askIndexRouter(deps.analyses));

  app.use(notFoundHandler);
  app.use(errorHandler(deps.logger));
  return app;
}
