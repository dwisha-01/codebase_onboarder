import { describe, expect, it } from 'vitest';
import { checkGit, GIT_MISSING_MESSAGE, type ExecFileFn } from '../src/system/git.js';

describe('checkGit', () => {
  it('parses the version on success', async () => {
    const exec: ExecFileFn = async () => ({ stdout: 'git version 2.47.1.windows.2\n' });
    await expect(checkGit('git', exec)).resolves.toEqual({
      ok: true,
      version: '2.47.1.windows.2',
      error: null,
    });
  });

  it('passes the binary without a shell and with a timeout', async () => {
    const calls: unknown[][] = [];
    const exec: ExecFileFn = async (...args) => {
      calls.push(args);
      return { stdout: 'git version 2.43.0' };
    };
    await checkGit('C:\\Program Files\\Git\\cmd\\git.exe', exec);
    expect(calls[0]).toEqual([
      'C:\\Program Files\\Git\\cmd\\git.exe',
      ['--version'],
      { timeout: 10_000, windowsHide: true },
    ]);
  });

  it('returns the install instructions when git is not on PATH', async () => {
    const exec: ExecFileFn = async () => {
      throw Object.assign(new Error('spawn git ENOENT'), { code: 'ENOENT' });
    };
    const result = await checkGit('git', exec);
    expect(result).toEqual({ ok: false, version: null, error: GIT_MISSING_MESSAGE });
    expect(result.error).toMatch(/git-scm\.com/);
    expect(result.error).toMatch(/GIT_BINARY/);
  });

  it('reports other failures', async () => {
    const exec: ExecFileFn = async () => {
      throw new Error('timed out');
    };
    const result = await checkGit('git', exec);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/timed out/);
  });
});
