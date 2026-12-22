import { execFile } from 'node:child_process';
import type { GitStatus } from '@onboarder/shared';

export type ExecFileFn = (
  file: string,
  args: string[],
  options: { timeout: number; windowsHide: boolean },
) => Promise<{ stdout: string }>;

const defaultExecFile: ExecFileFn = (file, args, options) =>
  new Promise((resolve, reject) => {
    // execFile never goes through a shell, so the binary name cannot inject commands.
    execFile(file, args, options, (error, stdout) => {
      if (error) reject(error);
      else resolve({ stdout: String(stdout) });
    });
  });

export const GIT_MISSING_MESSAGE =
  'git was not found. Install Git from https://git-scm.com/downloads (on Windows, keep "Git from the command line" enabled), ' +
  'open a new terminal so PATH is refreshed, and restart the server. If git lives elsewhere, set GIT_BINARY to its full path.';

export async function checkGit(
  gitBinary: string,
  runFile: ExecFileFn = defaultExecFile,
): Promise<GitStatus & { error: string | null }> {
  try {
    const { stdout } = await runFile(gitBinary, ['--version'], {
      timeout: 10_000,
      windowsHide: true,
    });
    const match = /git version (\S+)/.exec(stdout);
    return { ok: true, version: match?.[1] ?? stdout.trim(), error: null };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return {
      ok: false,
      version: null,
      error: code === 'ENOENT' ? GIT_MISSING_MESSAGE : `git --version failed: ${String(error)}`,
    };
  }
}
