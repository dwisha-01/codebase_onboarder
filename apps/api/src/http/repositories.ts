import { Router } from 'express';
import { apiContract } from '@onboarder/shared';
import type { AnalysisService } from '../analyses/service.js';
import type { AuthStore } from '../auth/store.js';
import { currentUser } from './auth.js';
import { HttpError } from './errors.js';
import { rateLimit } from './rate-limit.js';
import { registerRoute } from './route.js';

export function repositoriesRouter(
  analyses: AnalysisService,
  options: { analyzePerHour: number; auth?: AuthStore },
): Router {
  const router = Router();
  // Each analysis clones and parses a repository, so submissions are limited per client.
  router.post(
    apiContract.analyzeRepository.path,
    rateLimit({ limit: options.analyzePerHour, windowMs: 3_600_000, name: 'analyze' }),
  );

  registerRoute(router, apiContract.analyzeRepository, async ({ body, res }) => {
    const result = await analyses.submitOrReuse(body);
    // The analysis (new, or reused from the cache of the same commit) joins this user's list.
    const user = currentUser(res);
    if (user && options.auth) options.auth.linkAnalysis(user.id, result.analysisId);
    return result;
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
