import { Router } from 'express';
import { apiContract } from '@onboarder/shared';
import type { AnalysisReadService } from '../analyses/read-service.js';
import { currentUser } from './auth.js';
import { registerRoute } from './route.js';

/** Read-only dashboard endpoints. All results were computed and stored when the analysis job finished. */
export function analysisReadRouter(read: AnalysisReadService): Router {
  const router = Router();
  registerRoute(router, apiContract.recentAnalyses, ({ query, res }) => ({
    analyses: read.recent(query.limit, currentUser(res)?.id),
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
  registerRoute(router, apiContract.flow, ({ params, query }) =>
    read.flow(params.id, query.entry, query.depth, query.maxNodes),
  );
  registerRoute(router, apiContract.modules, ({ params, query }) =>
    read.modules(params.id, query.level, query.role, query.maxImportsPerEdge),
  );
  registerRoute(router, apiContract.setupGuide, ({ params }) => read.setupGuide(params.id));
  registerRoute(router, apiContract.symbolImpact, ({ params, query }) =>
    read.symbolImpact(params.id, query.path, query.symbol, query.maxDepth),
  );
  registerRoute(router, apiContract.fileSymbols, ({ params, query }) =>
    read.fileSymbols(params.id, query.path),
  );
  registerRoute(router, apiContract.report, ({ params }) => read.report(params.id));
  registerRoute(router, apiContract.endpoints, ({ params }) => read.endpoints(params.id));
  registerRoute(router, apiContract.search, ({ params, query }) => read.search(params.id, query));
  return router;
}
