import { Router } from 'express';
import { apiContract, EMBEDDINGS_STAGE, stageAtLeast } from '@onboarder/shared';
import type { AnalysisService } from '../analyses/service.js';
import { HttpError } from './errors.js';
import { registerRoute } from './route.js';

export const SEMANTIC_SEARCH_NOTE =
  'Semantic retrieval: chunks ranked by embedding similarity and BM25 keyword match, merged with reciprocal rank fusion. Scores are relative, not probabilities.';

/** Throws unless the analysis finished and its Ask index can serve queries. */
export function requireAskIndex(analyses: AnalysisService, id: string): void {
  const job = analyses.status(id);
  if (!job) throw new HttpError(404, 'analysis_not_found', 'No analysis with this id.');
  if (!stageAtLeast(job.stage, EMBEDDINGS_STAGE)) {
    throw new HttpError(
      409,
      'analysis_not_ready',
      `This analysis is "${job.stage}". Ask becomes available when it is ready.`,
      { stage: job.stage },
    );
  }
  const index = analyses.indexes.status(id);
  if (index.state !== 'ready') {
    throw new HttpError(
      409,
      'ask_index_unavailable',
      index.reason?.message ??
        (index.state === 'indexing'
          ? 'The Ask index for this analysis is being built. Try again in a moment.'
          : 'The Ask index for this analysis is not built yet.'),
      { state: index.state, reason: index.reason },
    );
  }
}

export function askIndexRouter(analyses: AnalysisService): Router {
  const router = Router();
  registerRoute(router, apiContract.askIndex, ({ params }) => {
    if (!analyses.status(params.id)) {
      throw new HttpError(404, 'analysis_not_found', 'No analysis with this id.');
    }
    return analyses.indexes.status(params.id);
  });
  registerRoute(router, apiContract.semanticSearch, async ({ params, query, res }) => {
    requireAskIndex(analyses, params.id);
    const controller = new AbortController();
    // res 'close' before the response ends means the client went away (req 'close' fires once the body is read).
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });
    const hits = await analyses.retriever.retrieve(params.id, query.q, {
      limit: query.limit,
      signal: controller.signal,
    });
    return {
      query: query.q,
      results: hits.map(({ chunk: _chunk, ...hit }) => hit),
      embeddingModel: analyses.embedding.id,
      note: SEMANTIC_SEARCH_NOTE,
    };
  });
  return router;
}
