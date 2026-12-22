import fs from 'node:fs/promises';
import path from 'node:path';
import { DEMO_ANALYSIS_ID, parseGitHubUrl } from '@onboarder/shared';
import { directorySize } from '../ingestion/fs-utils.js';
import type { CloneResult } from '../ingestion/git-clone.js';

/** How the bundled demo repository is shown in the dashboard. It is never fetched from GitHub. */
export const DEMO_REPOSITORY_URL = 'https://github.com/codebase-onboarder/demo-notes-api';
export const DEMO_REPOSITORY = parseGitHubUrl(DEMO_REPOSITORY_URL);

/**
 * "Clones" a local folder by copying it (DEMO_MODE): no git, no network. Symlinks are copied as
 * links, not followed, and the scanner then omits them as usual.
 */
export async function copyLocalSource(source: string, destination: string): Promise<CloneResult> {
  await fs.access(source);
  await fs.cp(source, destination, { recursive: true, dereference: false, verbatimSymlinks: true });
  return {
    commitSha: 'bundled-demo',
    resolvedRef: 'main',
    sizeBytes: await directorySize(destination),
  };
}

export function isDemo(id: string): boolean {
  return id === DEMO_ANALYSIS_ID;
}

export async function demoSourceExists(dir: string): Promise<boolean> {
  try {
    return (await fs.stat(path.join(dir, 'package.json'))).isFile();
  } catch {
    return false;
  }
}
