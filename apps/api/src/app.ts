import express, { type Express } from 'express';
import { pinoHttp } from 'pino-http';
import type { Logger } from './logger.js';
import { errorHandler, notFoundHandler } from './http/errors.js';
import { healthRouter, type HealthDeps } from './http/health.js';

export interface AppDeps extends HealthDeps {
  logger: Logger;
}

/** Builds the Express app from explicit dependencies so tests can inject fakes. */
export function createApp(deps: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(pinoHttp({ logger: deps.logger }));

  app.use(healthRouter(deps));

  app.use(notFoundHandler);
  app.use(errorHandler(deps.logger));
  return app;
}
