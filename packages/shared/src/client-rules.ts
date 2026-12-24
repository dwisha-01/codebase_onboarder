import { isTerminalStage, parseGitHubUrl, validateRef, type AnalysisStage } from './repository.js';

/*
 * Rules both apps (web and mobile) follow on the client side: the analyze form, the example
 * repositories, how the progress screen polls, and how stages are described.
 */

// --- Analyze form -------------------------------------------------------------------------------

export interface AnalyzeFormErrors {
  url?: string;
  ref?: string;
}

/** Same rules as the server (shared code): https://github.com/owner/name and a safe branch/tag name. */
export function validateAnalyzeForm(values: { url: string; ref: string }): AnalyzeFormErrors {
  const errors: AnalyzeFormErrors = {};
  if (!values.url.trim()) errors.url = 'Enter a GitHub repository URL.';
  else {
    try {
      parseGitHubUrl(values.url);
    } catch (error) {
      errors.url = (error as Error).message;
    }
  }
  if (values.ref.trim()) {
    try {
      validateRef(values.ref);
    } catch (error) {
      errors.ref = (error as Error).message;
    }
  }
  return errors;
}

export const EXAMPLE_REPOSITORIES = [
  {
    url: 'https://github.com/pallets/flask',
    label: 'pallets/flask',
    description: 'Python web framework',
  },
  {
    url: 'https://github.com/expressjs/express',
    label: 'expressjs/express',
    description: 'Node.js web framework',
  },
  {
    url: 'https://github.com/gin-gonic/gin',
    label: 'gin-gonic/gin',
    description: 'Go HTTP framework',
  },
] as const;

// --- Progress polling ---------------------------------------------------------------------------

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

// --- Stage descriptions -------------------------------------------------------------------------

export const STAGE_TEXT: Record<AnalysisStage, string> = {
  queued: 'Waiting for a free worker',
  cloning: 'Shallow-cloning the repository',
  scanning: 'Scanning and classifying files',
  analyzing: 'Parsing code: symbols, imports, endpoints',
  graphing: 'Building the dependency graph',
  chunking: 'Splitting code for Q&A',
  embedding: 'Computing embeddings for Q&A',
  ready: 'Done',
  failed: 'Failed',
};

/** Where a failed analysis stopped (index into STAGE_ORDER), from its last progress value. */
export function failedStageIndex(progress: number): number {
  const thresholds = [0, 0.02, 0.15, 0.35, 0.55, 0.6, 0.7, 1];
  let index = 0;
  for (let i = 0; i < thresholds.length; i++) if (progress >= thresholds[i]!) index = i;
  return index;
}

// --- Impact ------------------------------------------------------------------------------------

/** Shown with every impact view: an import is not proof that a change breaks the importer. */
export const IMPACT_NOTE =
  'A static import relationship does not prove that a change will break the importing file: it depends on what changed and how it is used.';
