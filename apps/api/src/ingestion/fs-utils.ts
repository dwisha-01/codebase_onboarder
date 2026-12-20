import fs from 'node:fs/promises';
import path from 'node:path';

/** Total size of regular files under a directory. Tolerates files vanishing mid-walk (git is writing). */
export async function directorySize(root: string): Promise<number> {
  let total = 0;
  const stack = [root];
  while (stack.length > 0) {
    const dir = stack.pop()!;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile()) {
        try {
          total += (await fs.lstat(full)).size;
        } catch {
          // Removed or renamed while walking.
        }
      }
    }
  }
  return total;
}

/**
 * Deletes a directory tree. Retries because Windows briefly locks files after a process exits and
 * git marks pack files read-only (Node's rm handles the read-only bit).
 */
export async function removeDirectory(dir: string): Promise<void> {
  await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

/** Converts an OS-relative path to the forward-slash form stored in the database. */
export function toPosixPath(relative: string, separator: string = path.sep): string {
  return separator === '\\' ? relative.split('\\').join('/') : relative;
}

/**
 * Joins a stored forward-slash path onto a base directory and guarantees the result stays inside it.
 * Throws for absolute paths, drive letters, '..' escapes and NUL bytes.
 */
export function safeJoin(base: string, posixRelative: string, p: path.PlatformPath = path): string {
  if (posixRelative.includes('\0')) throw new Error('Path contains a NUL byte');
  const parts = posixRelative.split('/');
  if (
    parts.some(
      (part) =>
        part === '..' ||
        part === '.' ||
        part === '' ||
        /^[A-Za-z]:/.test(part) ||
        part.includes('\\'),
    )
  ) {
    throw new Error(`Unsafe relative path: ${posixRelative}`);
  }
  const resolvedBase = p.resolve(base);
  const target = p.resolve(resolvedBase, ...parts);
  const relative = p.relative(resolvedBase, target);
  if (relative === '' || relative.startsWith('..') || p.isAbsolute(relative)) {
    throw new Error(`Path escapes its base directory: ${posixRelative}`);
  }
  return target;
}
