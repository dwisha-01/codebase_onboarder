import { z } from 'zod';

/**
 * Validation for repository input. Pure (no Node APIs) so the web form and the API apply the
 * exact same rules. The raw string is checked BEFORE any URL parsing, because `new URL()` would
 * silently normalize `https://github.com/a/b/../../evil` into `https://github.com/evil`.
 */

export interface GitHubRepository {
  owner: string;
  name: string;
  /** Canonical form, always `https://github.com/<owner>/<name>`. */
  url: string;
}

export type RepositoryInputError =
  'not_https_github' | 'invalid_owner' | 'invalid_name' | 'invalid_ref';

export class RepositoryInputValidationError extends Error {
  constructor(
    readonly reason: RepositoryInputError,
    message: string,
  ) {
    super(message);
    this.name = 'RepositoryInputValidationError';
  }
}

// GitHub usernames/orgs: 1-39 alphanumerics or single hyphens, not starting or ending with a hyphen.
const OWNER = /^(?!-)(?!.*--)[A-Za-z0-9-]{1,39}(?<!-)$/;
// Repository names: letters, digits, '.', '_', '-' (GitHub rejects '.' and '..').
const NAME = /^[A-Za-z0-9._-]{1,100}$/;
const URL_SHAPE = /^https:\/\/github\.com\/([^/?#\s]+)\/([^/?#\s]+?)(?:\.git)?\/?$/;

export const REF_PATTERN = /^[A-Za-z0-9._/-]+$/;
export const MAX_REF_LENGTH = 255;

export function parseGitHubUrl(input: string): GitHubRepository {
  const raw = input.trim();
  const match = URL_SHAPE.exec(raw);
  if (!match) {
    throw new RepositoryInputValidationError(
      'not_https_github',
      'Use a public repository URL of the form https://github.com/owner/name.',
    );
  }
  const owner = match[1]!;
  const name = match[2]!;
  if (!OWNER.test(owner)) {
    throw new RepositoryInputValidationError(
      'invalid_owner',
      `"${owner}" is not a valid GitHub owner name.`,
    );
  }
  if (!NAME.test(name) || name === '.' || name === '..' || name.endsWith('.git')) {
    throw new RepositoryInputValidationError(
      'invalid_name',
      `"${name}" is not a valid repository name.`,
    );
  }
  return { owner, name, url: `https://github.com/${owner}/${name}` };
}

/**
 * A branch or tag name. Allowed characters are [A-Za-z0-9._/-]; additionally rejects the forms git
 * itself refuses or that could be mistaken for options or paths: leading '-' or '/', trailing '/' or
 * '.', '..', '//', '@{', a '.lock' suffix, and components starting with '.'.
 */
export function validateRef(input: string): string {
  const ref = input.trim();
  const fail = (why: string): never => {
    throw new RepositoryInputValidationError(
      'invalid_ref',
      `Invalid branch or tag "${input}": ${why}.`,
    );
  };
  if (ref.length === 0) fail('it is empty');
  if (ref.length > MAX_REF_LENGTH) fail(`it is longer than ${MAX_REF_LENGTH} characters`);
  if (!REF_PATTERN.test(ref)) fail('only letters, digits, ".", "_", "/" and "-" are allowed');
  if (ref.startsWith('-')) fail('it cannot start with "-"');
  if (ref.startsWith('/') || ref.endsWith('/')) fail('it cannot start or end with "/"');
  if (ref.endsWith('.')) fail('it cannot end with "."');
  if (ref.endsWith('.lock')) fail('it cannot end with ".lock"');
  if (ref.includes('..')) fail('it cannot contain ".."');
  if (ref.includes('//')) fail('it cannot contain "//"');
  if (ref.split('/').some((part) => part.startsWith('.'))) fail('no part of it can start with "."');
  return ref;
}

export const AnalyzeRequestSchema = z
  .object({
    url: z.string().max(300),
    ref: z
      .string()
      .max(MAX_REF_LENGTH + 10)
      .optional(),
  })
  .superRefine((value, ctx) => {
    try {
      parseGitHubUrl(value.url);
    } catch (error) {
      ctx.addIssue({ code: 'custom', path: ['url'], message: (error as Error).message });
    }
    if (value.ref !== undefined && value.ref.trim() !== '') {
      try {
        validateRef(value.ref);
      } catch (error) {
        ctx.addIssue({ code: 'custom', path: ['ref'], message: (error as Error).message });
      }
    }
  });
export type AnalyzeRequest = z.input<typeof AnalyzeRequestSchema>;

export const AnalyzeResponseSchema = z.object({
  analysisId: z.string(),
  /** True when this exact commit was already analyzed and that analysis is returned. */
  reused: z.boolean().optional(),
});
export type AnalyzeResponse = z.infer<typeof AnalyzeResponseSchema>;

export const ANALYSIS_STAGES = [
  'queued',
  'cloning',
  'scanning',
  'analyzing',
  'graphing',
  'chunking',
  'embedding',
  'ready',
  'failed',
] as const;
export const AnalysisStageSchema = z.enum(ANALYSIS_STAGES);
export type AnalysisStage = z.infer<typeof AnalysisStageSchema>;

/** Pipeline order of the working stages (failed is not part of the order). */
export const STAGE_ORDER: readonly AnalysisStage[] = [
  'queued',
  'cloning',
  'scanning',
  'analyzing',
  'graphing',
  'chunking',
  'embedding',
  'ready',
];

/** True when `stage` has reached (or passed) `minimum`. A failed analysis has reached nothing. */
export function stageAtLeast(stage: AnalysisStage, minimum: AnalysisStage): boolean {
  if (stage === 'failed') return false;
  return STAGE_ORDER.indexOf(stage) >= STAGE_ORDER.indexOf(minimum);
}

/**
 * Scan, code-analysis and graph results are stored at the end of `graphing`, so the read APIs
 * (overview, files, dependencies, graph, impact, architecture, search) are usable from `chunking` on.
 * Ask additionally needs `ready` (embeddings).
 */
export const GRAPH_DATA_STAGE: AnalysisStage = 'chunking';
export const EMBEDDINGS_STAGE: AnalysisStage = 'ready';

export function graphDataAvailable(stage: AnalysisStage): boolean {
  return stageAtLeast(stage, GRAPH_DATA_STAGE);
}

export function isTerminalStage(stage: AnalysisStage): boolean {
  return stage === 'ready' || stage === 'failed';
}

export const AnalysisErrorSchema = z.object({
  /** Machine-readable, e.g. repository_not_found, ref_not_found, clone_timeout, repository_too_large. */
  code: z.string(),
  message: z.string(),
});
export type AnalysisError = z.infer<typeof AnalysisErrorSchema>;

export const AnalysisIdParamsSchema = z.object({ id: z.uuid() });

/** Fixed id of the bundled demo analysis (DEMO_MODE), so its URL never changes. */
export const DEMO_ANALYSIS_ID = '0de30000-0000-4000-8000-000000000000';

export const AnalysisStatusSchema = z.object({
  analysisId: z.string(),
  stage: AnalysisStageSchema,
  /** Overall progress from 0 to 1. */
  progress: z.number().min(0).max(1),
  error: AnalysisErrorSchema.nullable(),
  attempts: z.number().int().nonnegative(),
  canRetry: z.boolean(),
  updatedAt: z.string(),
});
export type AnalysisStatus = z.infer<typeof AnalysisStatusSchema>;
