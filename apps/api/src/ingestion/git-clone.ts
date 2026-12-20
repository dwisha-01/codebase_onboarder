import { spawn } from 'node:child_process';
import { directorySize } from './fs-utils.js';
import { killProcessTree, runFile } from './process.js';

export type CloneErrorCode =
  | 'repository_not_found'
  | 'ref_not_found'
  | 'clone_timeout'
  | 'repository_too_large'
  | 'network_error'
  | 'git_unavailable'
  | 'clone_cancelled'
  | 'clone_failed';

export class CloneError extends Error {
  constructor(
    readonly code: CloneErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'CloneError';
  }
}

export interface CloneOptions {
  gitBinary: string;
  url: string;
  ref: string | null;
  destination: string;
  timeoutMs: number;
  maxBytes: number;
  signal?: AbortSignal;
  /** Transport protocols git may use. Production: https only. Tests add "file" for local fixtures. */
  allowedProtocols?: string[];
  sizeCheckIntervalMs?: number;
}

export interface CloneResult {
  commitSha: string;
  /** Branch that was checked out, or the requested tag. */
  resolvedRef: string | null;
  sizeBytes: number;
}

/**
 * Arguments for a shallow, single-branch clone without submodules, tags, symlinks or credential
 * prompts. The URL always follows `--`, so it can never be read as an option.
 */
export function buildCloneArgs(
  url: string,
  ref: string | null,
  destination: string,
  allowedProtocols: string[] = ['https'],
): string[] {
  const config = [
    'protocol.allow=never',
    ...allowedProtocols.map((protocol) => `protocol.${protocol}.allow=always`),
    'credential.helper=', // no credential managers (they can pop up login windows on Windows)
    'core.symlinks=false', // symlinks become plain files, so nothing can point outside the clone
    'core.autocrlf=false', // keep bytes as committed so sizes and line numbers are exact
    'core.longpaths=true', // allow deep paths on Windows
    'submodule.recurse=false',
    'advice.detachedHead=false',
  ];
  return [
    ...config.flatMap((entry) => ['-c', entry]),
    'clone',
    '--depth',
    '1',
    '--single-branch',
    '--no-tags',
    '--no-recurse-submodules',
    ...(ref ? ['--branch', ref] : []),
    '--',
    url,
    destination,
  ];
}

/** Environment that guarantees git never waits for input. */
export function gitEnvironment(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return {
    ...base,
    GIT_TERMINAL_PROMPT: '0',
    GCM_INTERACTIVE: 'never',
    GIT_ASKPASS: '',
    SSH_ASKPASS: '',
    GIT_LFS_SKIP_SMUDGE: '1',
  };
}

export function classifyCloneFailure(stderr: string, ref: string | null): CloneError {
  const tail = stderr.trim().split(/\r?\n/).slice(-3).join(' ').slice(-400);
  if (/Remote branch .* not found|couldn't find remote ref|not found in upstream/i.test(stderr)) {
    return new CloneError(
      'ref_not_found',
      `Branch or tag "${ref}" was not found in the repository. (Commit SHAs are not supported; use a branch or tag.)`,
    );
  }
  if (
    /Repository not found|could not read Username|terminal prompts disabled|Authentication failed|returned error: 40[134]/i.test(
      stderr,
    )
  ) {
    return new CloneError(
      'repository_not_found',
      'Repository not found. Check the URL; private repositories are not supported.',
    );
  }
  if (
    /Could not resolve host|Failed to connect|unable to access|SSL certificate|timed out|Connection reset/i.test(
      stderr,
    )
  ) {
    return new CloneError('network_error', `Could not reach GitHub: ${tail}`);
  }
  return new CloneError('clone_failed', `git clone failed: ${tail || 'no error output'}`);
}

export async function cloneRepository(options: CloneOptions): Promise<CloneResult> {
  const env = gitEnvironment();
  const args = buildCloneArgs(
    options.url,
    options.ref,
    options.destination,
    options.allowedProtocols,
  );

  await new Promise<void>((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(new CloneError('clone_cancelled', 'Clone was cancelled.'));
      return;
    }
    const child = spawn(options.gitBinary, args, {
      env,
      windowsHide: true,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'ignore', 'pipe'],
    });

    let stderr = '';
    let stopReason: CloneError | null = null;
    let settled = false;
    let checkingSize = false;

    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => {
      if (stderr.length < 64 * 1024) stderr += chunk;
    });

    const stop = (reason: CloneError) => {
      if (stopReason) return;
      stopReason = reason;
      killProcessTree(child);
    };

    const timeout = setTimeout(
      () =>
        stop(
          new CloneError(
            'clone_timeout',
            `Clone did not finish within ${Math.round(options.timeoutMs / 1000)} seconds.`,
          ),
        ),
      options.timeoutMs,
    );
    const sizeTimer = setInterval(() => {
      if (checkingSize) return;
      checkingSize = true;
      directorySize(options.destination)
        .then((size) => {
          if (size > options.maxBytes) stop(tooLarge(options.maxBytes));
        })
        .finally(() => {
          checkingSize = false;
        });
    }, options.sizeCheckIntervalMs ?? 1000);
    const onAbort = () => stop(new CloneError('clone_cancelled', 'Clone was cancelled.'));
    options.signal?.addEventListener('abort', onAbort, { once: true });

    const finish = (error: Error | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      clearInterval(sizeTimer);
      options.signal?.removeEventListener('abort', onAbort);
      if (error) reject(error);
      else resolve();
    };

    child.on('error', (error: NodeJS.ErrnoException) => {
      finish(
        error.code === 'ENOENT'
          ? new CloneError('git_unavailable', 'git is not installed or not on PATH.')
          : new CloneError('clone_failed', `Could not start git: ${error.message}`),
      );
    });
    child.on('close', (code) => {
      if (stopReason) finish(stopReason);
      else if (code !== 0) finish(classifyCloneFailure(stderr, options.ref));
      else finish(null);
    });
  });

  // The periodic check can miss a fast clone, so check the final size too.
  const sizeBytes = await directorySize(options.destination);
  if (sizeBytes > options.maxBytes) throw tooLarge(options.maxBytes);

  const git = (gitArgs: string[]) =>
    runFile(options.gitBinary, ['-C', options.destination, ...gitArgs], { env, timeoutMs: 15_000 });
  const commitSha = await git(['rev-parse', 'HEAD']);
  const branch = await git(['rev-parse', '--abbrev-ref', 'HEAD']);
  return { commitSha, resolvedRef: branch === 'HEAD' ? options.ref : branch, sizeBytes };
}

function tooLarge(maxBytes: number): CloneError {
  return new CloneError(
    'repository_too_large',
    `Repository is larger than the ${Math.round(maxBytes / (1024 * 1024))} MB clone limit.`,
  );
}
