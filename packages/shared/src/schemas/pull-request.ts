import { z } from 'zod';
import { FileRoleSchema } from '../roles.js';

export const PULL_REQUEST_NOTE =
  'Based on static imports in this analysis; it does not run the code or the tests.';

export const PullRequestRequestSchema = z.object({ url: z.string().trim().min(1).max(500) });
export type PullRequestRequest = z.infer<typeof PullRequestRequestSchema>;

const EndpointRefSchema = z.object({
  method: z.string(),
  route: z.string(),
  path: z.string(),
  line: z.number().int(),
});

export const PullRequestFileSchema = z.object({
  path: z.string(),
  previousPath: z.string().nullable(),
  status: z.enum(['added', 'removed', 'modified', 'renamed', 'other']),
  additions: z.number().int(),
  deletions: z.number().int(),
  /** Whether this path exists in the analyzed commit (new files don't). */
  inAnalysis: z.boolean(),
  role: FileRoleSchema.nullable(),
  language: z.string().nullable(),
  isEntry: z.boolean(),
  /** Files that import it directly. */
  usedBy: z.number().int(),
  /** Files that depend on it, up to three import steps away. */
  affected: z.number().int(),
  /** HTTP endpoints declared in this file. */
  endpoints: z.array(EndpointRefSchema),
  /** Test files that import it (directly or within three steps) or are named after it. */
  tests: z.array(z.string()),
});
export type PullRequestFile = z.infer<typeof PullRequestFileSchema>;

export const PullRequestResponseSchema = z.object({
  note: z.literal(PULL_REQUEST_NOTE),
  pr: z.object({
    number: z.number().int(),
    title: z.string(),
    author: z.string().nullable(),
    state: z.enum(['open', 'closed', 'merged']),
    draft: z.boolean(),
    url: z.string(),
    baseRef: z.string(),
    baseSha: z.string(),
    headRef: z.string(),
    additions: z.number().int(),
    deletions: z.number().int(),
    changedFiles: z.number().int(),
  }),
  analysisCommit: z.string().nullable(),
  /** The analysis is of the PR's base commit, so import data matches what the PR changes. */
  baseMatches: z.boolean(),
  files: z.array(PullRequestFileSchema),
  /** GitHub lists at most 300 files here; larger PRs are cut off. */
  truncated: z.boolean(),
  summary: z.object({
    /** Files outside the PR that depend on what it changes (up to three steps). */
    affectedFiles: z.array(z.string()),
    affectedCount: z.number().int(),
    /** Endpoints in changed files or in files that depend on them. */
    endpoints: z.array(EndpointRefSchema.extend({ changedDirectly: z.boolean() })),
    entryPointsTouched: z.array(z.string()),
    /** Tests worth running for this PR. */
    tests: z.array(z.string()),
    /** Changed application source files with no test found for them. */
    untested: z.array(z.string()),
    /** Files the PR doesn't change that still import a file it deletes or renames away. */
    brokenImports: z.array(z.object({ path: z.string(), imports: z.string() })),
    /** The changed files with the widest reach, to review first. */
    reviewFirst: z.array(z.string()),
  }),
});
export type PullRequestResponse = z.infer<typeof PullRequestResponseSchema>;
