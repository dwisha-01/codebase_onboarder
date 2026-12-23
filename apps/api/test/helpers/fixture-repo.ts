import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export type FixtureFiles = Record<string, string | Buffer>;

const tracked: string[] = [];

/** Creates a temp directory that `cleanupFixtures()` removes. */
export function makeTempDir(prefix = 'onboarder-test-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tracked.push(dir);
  return dir;
}

/** Writes files (forward-slash keys) under a directory. */
export function writeFiles(root: string, files: FixtureFiles): void {
  for (const [relative, content] of Object.entries(files)) {
    const full = path.join(root, ...relative.split('/'));
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
}

export function git(cwd: string, args: string[]): string {
  return execFileSync(
    'git',
    [
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.com',
      '-c',
      'core.autocrlf=false',
      '-c',
      'core.longpaths=true', // deep fixture trees exceed MAX_PATH on Windows
      ...args,
    ],
    {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      // Never wait for a prompt or a credential helper (Git Credential Manager on Windows).
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
      timeout: 30_000,
    },
  ).trim();
}

export interface FixtureRepo {
  dir: string;
  /** file:// URL git can clone from (works on Windows and POSIX). */
  url: string;
}

/** A small git repository on disk with one commit on `main` containing `files`. */
export function createFixtureRepo(files: FixtureFiles): FixtureRepo {
  const dir = makeTempDir('onboarder-fixture-');
  git(dir, ['init', '-q', '-b', 'main']);
  writeFiles(dir, files);
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'fixture']);
  return { dir, url: pathToFileURL(dir).href };
}

/** Error codes Windows gives while another process still has a file in the tree open. */
const WINDOWS_LOCKED = new Set(['EBUSY', 'EPERM', 'ENOTEMPTY']);

/**
 * Deletes every temp directory made so far. On Windows a git helper of a clone that a test stopped
 * on purpose (timeout, cancel) can keep the source repository open for a while after the clone has
 * returned; such a directory is kept on the list and tried again at the next cleanup instead of
 * failing a test that passed. Anything still locked at the end stays in the OS temp folder.
 */
export function cleanupFixtures(): void {
  for (const dir of tracked.splice(0)) {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? '';
      if (process.platform !== 'win32' || !WINDOWS_LOCKED.has(code)) throw error;
      tracked.push(dir);
    }
  }
}

/** Deterministic pseudo-random bytes (incompressible, so git cannot shrink them). */
export function noise(bytes: number, seed = 1): Buffer {
  const buffer = Buffer.alloc(bytes);
  let state = seed;
  for (let i = 0; i < bytes; i++) {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    buffer[i] = state >> 16;
  }
  return buffer;
}

/** The 8-byte PNG signature plus some bytes: a binary file. */
export const PNG_BYTES = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]),
  noise(200),
]);
