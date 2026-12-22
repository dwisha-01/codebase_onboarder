import { pino, type Logger } from 'pino';
import type { Config } from './config.js';
import { REDACTED_PATHS } from './http/security.js';

export type { Logger };

/** Structured JSON logs; pretty-printed only in development on an interactive terminal. */
export function createLogger(
  config: Pick<Config, 'env' | 'logLevel'>,
  destination?: NodeJS.WritableStream,
): Logger {
  const pretty = config.env === 'development' && process.stdout.isTTY;
  const options = {
    level: config.env === 'test' ? 'silent' : config.logLevel,
    base: { service: 'onboarder-api' },
    // API keys, cookies and auth headers are replaced with "[Redacted]" in every log line.
    redact: { paths: REDACTED_PATHS, censor: '[Redacted]' },
    ...(pretty && !destination
      ? { transport: { target: 'pino-pretty', options: { colorize: true } } }
      : {}),
  };
  return destination ? pino(options, destination as pino.DestinationStream) : pino(options);
}
