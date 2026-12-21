import { Router } from 'express';
import { apiContract } from '@onboarder/shared';
import type { AnalysisReadService } from '../analyses/read-service.js';
import { registerRoute } from './route.js';

/** Read-only dashboard endpoints. All results were computed and stored when the analysis job finished. */
export function analysisReadRouter(read: AnalysisReadService): Router {
  const router = Router();
  registerRoute(router, apiContract.recentAnalyses, ({ query }) => ({
    analyses: read.recent(query.limit),
  }));
  registerRoute(router, apiContract.overview, ({ params, query }) =>
    read.overview(params.id, query.scope),
  );
  registerRoute(router, apiContract.files, ({ params }) => read.files(params.id));
  registerRoute(router, apiContract.fileContent, ({ params, query }) =>
    read.fileContent(params.id, query.path),
  );
  registerRoute(router, apiContract.dependencies, ({ params }) => read.dependencies(params.id));
  registerRoute(router, apiContract.graph, ({ params, query }) => read.graph(params.id, query));
  registerRoute(router, apiContract.impact, ({ params, query }) =>
    read.impact(params.id, query.path, query.maxDepth),
  );
  registerRoute(router, apiContract.architecture, ({ params }) => read.architecture(params.id));
  registerRoute(router, apiContract.endpoints, ({ params }) => read.endpoints(params.id));
  registerRoute(router, apiContract.search, ({ params, query }) => read.search(params.id, query));
  return router;
}
