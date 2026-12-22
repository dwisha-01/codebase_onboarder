import type { ErrorRequestHandler, RequestHandler } from 'express';
import type { ErrorResponse } from '@onboarder/shared';
import { ZodError } from 'zod';
import type { Logger } from '../logger.js';

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new HttpError(404, 'not_found', `No route for ${req.method} ${req.path}`));
};

export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (error: unknown, _req, res, _next) => {
    let body: ErrorResponse;
    let status: number;

    if (error instanceof HttpError) {
      status = error.status;
      body = { error: { code: error.code, message: error.message, details: error.details } };
    } else if (error instanceof ZodError) {
      status = 400;
      body = {
        error: { code: 'validation_error', message: 'Request is invalid.', details: error.issues },
      };
    } else if (isBodyParserError(error)) {
      status = error.status;
      body =
        status === 413
          ? { error: { code: 'payload_too_large', message: 'The request body is too large.' } }
          : { error: { code: 'invalid_body', message: error.message } };
    } else {
      status = 500;
      logger.error({ err: error }, 'Unhandled error');
      body = { error: { code: 'internal_error', message: 'Something went wrong on the server.' } };
    }

    if (status >= 500 && error instanceof HttpError) logger.error({ err: error }, error.message);
    res.status(status).json(body);
  };
}

function isBodyParserError(error: unknown): error is { status: number; message: string } {
  return (
    typeof error === 'object' &&
    error !== null &&
    'type' in error &&
    'status' in error &&
    typeof (error as { status: unknown }).status === 'number'
  );
}
