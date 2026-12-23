import { Router } from 'express';
import { apiContract } from '@onboarder/shared';
import type { AnalysisReadService } from '../analyses/read-service.js';
import type { GithubTokenStore } from '../auth/github-tokens.js';
import type { Db } from '../db/database.js';
import { pullRequestReport } from '../github/pull-request.js';
import { currentUser } from './auth.js';
import { rateLimit } from './rate-limit.js';
import { registerRoute } from './route.js';

export function pullRequestRouter(deps: {
  db: Db;
  read: AnalysisReadService;
  githubTokens: GithubTokenStore;
  fetch?: typeof fetch;
}): Router {
  const router = Router();
  // Each lookup costs GitHub API requests, which are limited per server without a token.
  router.post(
    apiContract.pullRequest.path,
    rateLimit({ limit: 30, windowMs: 60 * 60_000, name: 'pull-request' }),
  );
  registerRoute(router, apiContract.pullRequest, ({ params, body, res }) => {
    const user = currentUser(res);
    return pullRequestReport({
      db: deps.db,
      analysis: deps.read.requireReady(params.id),
      url: body.url,
      token: user ? deps.githubTokens.token(user.id) : null,
      fetch: deps.fetch,
    });
  });
  return router;
}
