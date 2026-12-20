import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type PathPlatform = 'win32' | 'posix';

export function platformOf(nodePlatform: NodeJS.Platform = process.platform): PathPlatform {
  return nodePlatform === 'win32' ? 'win32' : 'posix';
}

/** The `path` implementation for a platform, so Windows paths can be handled (and tested) on any OS. */
export function pathFor(platform: PathPlatform): path.PlatformPath {
  return platform === 'win32' ? path.win32 : path.posix;
}

/**
 * Strict absolute-path check. On Windows, `path.win32.isAbsolute('\\data')` is true even though
 * that path depends on the current drive, so we additionally require a drive letter or UNC prefix.
 */
export function isFullyQualified(p: string, platform: PathPlatform): boolean {
  if (platform === 'win32') {
    return /^[A-Za-z]:[\\/]/.test(p) || /^\\\\[^\\/]+[\\/][^\\/]+/.test(p);
  }
  return path.posix.isAbsolute(p);
}

/** Repository root, located from this file rather than the current working directory. */
export function repoRootFromModule(): string {
  // apps/api/src/lib/paths.ts -> four levels up
  return path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..', '..', '..');
}
