import {
  ApiError,
  isTerminalStage,
  nextPollDelay,
  type AnalysisStatus,
  type PollState,
} from '@onboarder/shared';

/**
 * Tracks what the shared polling rules need between polls: errors in a row, and how many polls
 * in a row showed nothing new. The same rules as the web app (packages/shared/client-rules.ts).
 */
export class PollTracker {
  private state: PollState = { stage: null, consecutiveErrors: 0, unchangedPolls: 0 };
  private last: string | null = null;

  success(status: AnalysisStatus): void {
    const key = `${status.stage}:${status.progress}`;
    this.state = {
      stage: status.stage,
      consecutiveErrors: 0,
      unchangedPolls: key === this.last ? this.state.unchangedPolls + 1 : 0,
    };
    this.last = key;
  }

  failure(error: unknown): void {
    this.state = {
      ...this.state,
      consecutiveErrors: this.state.consecutiveErrors + 1,
      notFound: error instanceof ApiError && error.status === 404,
    };
  }

  /** Milliseconds until the next poll, or false to stop (ready, failed, not found). */
  delay(): number | false {
    return nextPollDelay(this.state);
  }
}

export function isFinished(status: AnalysisStatus | undefined): boolean {
  return !!status && isTerminalStage(status.stage);
}
