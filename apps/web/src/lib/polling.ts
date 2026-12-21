import { isTerminalStage, type AnalysisStage } from '@onboarder/shared';

export const BASE_POLL_MS = 2000;
export const MAX_ERROR_BACKOFF_MS = 30_000;
export const MAX_IDLE_BACKOFF_MS = 10_000;

export interface PollState {
  /** Latest known stage, or null before the first answer. */
  stage: AnalysisStage | null;
  /** Failed requests in a row (resets after a success). */
  consecutiveErrors: number;
  /** Successful polls in a row that showed the same stage and progress. */
  unchangedPolls: number;
  /** The analysis does not exist: polling it again cannot help. */
  notFound?: boolean;
}

/**
 * Milliseconds until the next /status poll, or false to stop.
 * Stops on ready, failed and not-found. Polls every 2 s; backs off exponentially on errors (up to
 * 30 s) and gently while nothing changes (x1.5 per 10 unchanged polls, up to 10 s).
 */
export function nextPollDelay(state: PollState): number | false {
  if (state.notFound) return false;
  if (state.stage && isTerminalStage(state.stage)) return false;
  if (state.consecutiveErrors > 0)
    return Math.min(BASE_POLL_MS * 2 ** state.consecutiveErrors, MAX_ERROR_BACKOFF_MS);
  return Math.min(
    Math.round(BASE_POLL_MS * 1.5 ** Math.floor(state.unchangedPolls / 10)),
    MAX_IDLE_BACKOFF_MS,
  );
}
