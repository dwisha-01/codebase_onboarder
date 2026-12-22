import { Router } from 'express';
import { apiContract, type ModelStatus } from '@onboarder/shared';
import type { AnalysisReadService } from '../analyses/read-service.js';
import { polishQuestion } from '../interview/polish.js';
import type { GenerationProvider } from '../providers/generation.js';
import { HttpError } from './errors.js';
import { rateLimit } from './rate-limit.js';
import { registerRoute } from './route.js';

/** Interview review (evidence only) and optional wording polish with the local model. */
export function interviewRouter(
  read: AnalysisReadService,
  deps: {
    generation: GenerationProvider;
    generationStatus: () => ModelStatus;
    timeoutMs: number;
    polishPerMinute: number;
  },
): Router {
  const router = Router();
  registerRoute(router, apiContract.interview, ({ params }) => read.interview(params.id));
  router.post(
    apiContract.interviewPolish.path,
    rateLimit({ limit: deps.polishPerMinute, windowMs: 60_000, name: 'Interview polish' }),
  );
  registerRoute(router, apiContract.interviewPolish, async ({ params, body }) => {
    const question = read.interview(params.id).questions.find((q) => q.id === body.questionId);
    if (!question)
      throw new HttpError(404, 'question_not_found', 'No question with this id in this review.');
    return polishQuestion(question, {
      generation: deps.generation,
      generationStatus: deps.generationStatus,
      timeoutMs: deps.timeoutMs,
    });
  });
  return router;
}
