import { Router, type Response } from 'express';
import { apiContract, streamContract, type AskEvent } from '@onboarder/shared';
import { ZodError } from 'zod';
import type { AskService } from '../ask/ask-service.js';
import type { Logger } from '../logger.js';
import { GenerationCancelledError } from '../providers/generation.js';
import { currentUser } from './auth.js';
import { HttpError } from './errors.js';
import { rateLimit } from './rate-limit.js';
import { registerRoute } from './route.js';

/** Aborts when the client disconnects before the response finished. */
function disconnectSignal(res: Response): AbortSignal {
  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });
  return controller.signal;
}

export function askRouter(
  ask: AskService,
  options: { askPerMinute: number; logger: Logger },
): Router {
  const router = Router();
  const limiter = rateLimit({ limit: options.askPerMinute, windowMs: 60_000, name: 'Ask' });
  router.post(apiContract.ask.path, limiter);
  router.post(streamContract.askStream.path, limiter);

  registerRoute(router, apiContract.ask, ({ params, body, res }) =>
    ask.ask(params.id, body, { signal: disconnectSignal(res), userId: currentUser(res)?.id }),
  );

  registerRoute(router, apiContract.conversation, ({ params, res }) => {
    const conversation = ask.conversations.get(
      params.id,
      params.conversationId,
      currentUser(res)?.id,
    );
    if (!conversation) {
      throw new HttpError(
        404,
        'conversation_not_found',
        'This conversation has expired or does not exist.',
      );
    }
    return {
      conversationId: conversation.id,
      analysisId: conversation.analysisId,
      expiresAt: conversation.expiresAt,
      turns: conversation.turns,
    };
  });

  // Server-Sent Events: step*, sources, token*, then final (or error). Validation and readiness
  // errors are returned before the stream opens, as normal JSON errors with an HTTP status.
  router.post(streamContract.askStream.path, async (req, res) => {
    const params = streamContract.askStream.params.parse(req.params);
    const body = streamContract.askStream.body.parse(req.body);
    const userId = currentUser(res)?.id;
    ask.preflight(params.id, body, userId);

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    // An immediate comment gets bytes through proxies that wait for the first chunk.
    res.write(': stream open\n\n');

    const signal = disconnectSignal(res);
    const send = (event: AskEvent) => {
      if (res.writableEnded) return;
      const checked = streamContract.askStream.event.parse(event);
      res.write(`event: ${checked.type}\ndata: ${JSON.stringify(checked)}\n\n`);
    };
    const heartbeat = setInterval(() => {
      if (!res.writableEnded) res.write(': keep-alive\n\n');
    }, 15_000);
    try {
      await ask.ask(params.id, body, { signal, emit: send, userId });
    } catch (error) {
      if (!(error instanceof GenerationCancelledError) || !signal.aborted) {
        const known = error instanceof HttpError;
        if (!known && !(error instanceof ZodError))
          options.logger.error({ err: error }, 'ask stream failed');
        send({
          type: 'error',
          error: known
            ? { code: error.code, message: error.message }
            : { code: 'internal_error', message: 'Something went wrong while answering.' },
        });
      }
    } finally {
      clearInterval(heartbeat);
      res.end();
    }
  });
  return router;
}
