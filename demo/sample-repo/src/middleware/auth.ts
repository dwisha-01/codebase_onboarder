import type { RequestHandler } from 'express';
import { logger } from '../utils/logger.js';

/** Rejects requests without the shared token in the x-api-token header. */
export function requireToken(token: string): RequestHandler {
  return (req, res, next) => {
    if (token && req.header('x-api-token') === token) {
      next();
      return;
    }
    logger.warn(`rejected request to ${req.path}`);
    res.status(401).json({ error: 'missing or invalid token' });
  };
}
