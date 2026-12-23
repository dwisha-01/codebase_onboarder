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
  /** GitHub token for a private repository (sent as a header to github.com only). */
  token?: string | null;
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
export function gitEnvironment(
  base: NodeJS.ProcessEnv = process.env,
  token?: string | null,
): NodeJS.ProcessEnv {
  return {
    ...base,
    GIT_TERMINAL_PROMPT: '0',
    GCM_INTERACTIVE: 'never',
    GIT_ASKPASS: '',
    SSH_ASKPASS: '',
    GIT_LFS_SKIP_SMUDGE: '1',
    ...(token ? githubTokenConfig(token) : {}),
  };
}

/**
 * Passes a GitHub token to git as an Authorization header through GIT_CONFIG_* environment
 * variables (git 2.31+): never on the command line, where other processes could read it, and
 * scoped to https://github.com/ so git sends it nowhere else, not even after a redirect.
 */
export function githubTokenConfig(token: string): Record<string, string> {
  const basic = Buffer.from(`x-access-token:${token}`).toString('base64');
  return {
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader',
    GIT_CONFIG_VALUE_0: `Authorization: Basic ${basic}`,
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
      'Repository not found. Check the URL. If it is private, connect GitHub under Account settings and analyze it again.',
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

/** How long a stopped clone may wait for git to exit before it reports the stop anyway. */
const STOP_GRACE_MS = 5_000;

export async function cloneRepository(options: CloneOptions): Promise<CloneResult> {
  const env = gitEnvironment(process.env, options.token);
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

    let stopGrace: ReturnType<typeof setTimeout> | undefined;
    const stop = (reason: CloneError) => {
      if (stopReason) return;
      stopReason = reason;
      killProcessTree(child);
      // 'close' waits for every process holding git's stderr. A helper the kill missed (on
      // Windows, taskkill can miss one that starts at that moment) would keep it open, so a
      // stopped clone also finishes when git exits, or after a short grace period at the latest.
      stopGrace = setTimeout(() => finishStopped(), STOP_GRACE_MS);
    };
    const finishStopped = () => {
      child.stderr?.destroy();
      if (stopReason) finish(stopReason);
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
      clearTimeout(stopGrace);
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
    child.on('exit', () => {
      if (stopReason) finishStopped();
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

/**
 * Asks the remote which commit a branch or tag (or the default branch) points to, without
 * cloning. Same protocol and credential restrictions as the clone; the URL follows `--`.
 */
export function buildLsRemoteArgs(
  url: string,
  ref: string | null,
  allowedProtocols: string[] = ['https'],
): string[] {
  const config = [
    'protocol.allow=never',
    ...allowedProtocols.map((protocol) => `protocol.${protocol}.allow=always`),
    'credential.helper=',
  ];
  return [...config.flatMap((entry) => ['-c', entry]), 'ls-remote', '--', url, ref ?? 'HEAD'];
}

/** Picks the commit the clone would check out from `git ls-remote` output (branch before tag). */
export function pickRemoteCommit(output: string, ref: string | null): string | null {
  const refs = new Map<string, string>();
  for (const line of output.split(/\r?\n/)) {
    const [sha, name] = line.trim().split(/\s+/);
    if (sha && name && /^[0-9a-f]{40,64}$/.test(sha)) refs.set(name, sha);
  }
  if (!ref) return refs.get('HEAD') ?? null;
  return (
    refs.get(`refs/heads/${ref}`) ??
    refs.get(`refs/tags/${ref}^{}`) ?? // annotated tag: the commit it points to
    refs.get(`refs/tags/${ref}`) ??
    null
  );
}

/** Resolves the remote commit, or null when that is not possible (the caller then just clones). */
export async function resolveRemoteCommit(options: {
  gitBinary: string;
  url: string;
  ref: string | null;
  timeoutMs: number;
  allowedProtocols?: string[];
  token?: string | null;
}): Promise<string | null> {
  try {
    const output = await runFile(
      options.gitBinary,
      buildLsRemoteArgs(options.url, options.ref, options.allowedProtocols),
      { env: gitEnvironment(process.env, options.token), timeoutMs: options.timeoutMs },
    );
    return pickRemoteCommit(output, options.ref);
  } catch {
    return null;
  }
}
