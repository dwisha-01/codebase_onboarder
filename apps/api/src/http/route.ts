import type { Request, Response, Router } from 'express';
import type { EndpointDefinition, EndpointOutput } from '@onboarder/shared';
import type { z } from 'zod';
import { HttpError } from './errors.js';

type Parsed<T> = T extends z.ZodType ? z.output<T> : undefined;

export interface RouteContext<E extends EndpointDefinition> {
  params: Parsed<E['params']>;
  query: Parsed<E['query']>;
  body: Parsed<E['body']>;
  req: Request;
  res: Response;
  /** Overrides the success status for this response (e.g. 503 from a health check). */
  setStatus(status: number): void;
}

/**
 * Registers an Express route from a shared contract entry: validates params/query/body with the
 * contract's zod schemas and checks the handler's result against the response schema, so the API
 * cannot silently drift from what the web client expects.
 */
export function registerRoute<E extends EndpointDefinition>(
  router: Router,
  endpoint: E,
  handler: (ctx: RouteContext<E>) => EndpointOutput<E> | Promise<EndpointOutput<E>>,
): void {
  const method = endpoint.method.toLowerCase() as 'get' | 'post' | 'put' | 'delete';
  router[method](endpoint.path, async (req, res) => {
    let status = endpoint.successStatus ?? 200;
    const ctx = {
      params: (endpoint.params ? endpoint.params.parse(req.params) : undefined) as Parsed<
        E['params']
      >,
      query: (endpoint.query ? endpoint.query.parse(req.query) : undefined) as Parsed<E['query']>,
      body: (endpoint.body ? endpoint.body.parse(req.body) : undefined) as Parsed<E['body']>,
      req,
      res,
      setStatus: (next: number) => {
        status = next;
      },
    };
    const result = await handler(ctx);
    const checked = endpoint.response.safeParse(result);
    if (!checked.success) {
      throw new HttpError(
        500,
        'contract_violation',
        `Response for ${endpoint.path} broke the shared schema.`,
        checked.error.issues,
      );
    }
    res.status(status).json(checked.data);
  });
}
