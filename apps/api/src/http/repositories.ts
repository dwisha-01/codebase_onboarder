import { Router } from 'express';
import { apiContract } from '@onboarder/shared';
import type { AnalysisService } from '../analyses/service.js';
import { HttpError } from './errors.js';
import { rateLimit } from './rate-limit.js';
import { registerRoute } from './route.js';

export function repositoriesRouter(
  analyses: AnalysisService,
  options: { analyzePerHour: number },
): Router {
  const router = Router();
  // Each analysis clones and parses a repository, so submissions are limited per client.
  router.post(
    apiContract.analyzeRepository.path,
    rateLimit({ limit: options.analyzePerHour, windowMs: 3_600_000, name: 'analyze' }),
  );

  registerRoute(router, apiContract.analyzeRepository, ({ body }) => {
    return { analysisId: analyses.submit(body) };
  });

  registerRoute(router, apiContract.analysisStatus, ({ params }) => {
    const status = analyses.status(params.id);
    if (!status) throw new HttpError(404, 'analysis_not_found', 'No analysis with this id.');
    return status;
  });

  registerRoute(router, apiContract.retryAnalysis, ({ params }) => {
    analyses.retry(params.id);
    return { analysisId: params.id };
  });

  return router;
}
