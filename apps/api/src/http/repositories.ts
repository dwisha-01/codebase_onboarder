import { Router } from 'express';
import { apiContract } from '@onboarder/shared';
import type { AnalysisService } from '../analyses/service.js';
import { HttpError } from './errors.js';
import { registerRoute } from './route.js';

export function repositoriesRouter(analyses: AnalysisService): Router {
  const router = Router();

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
