import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildCloneArgs,
  classifyCloneFailure,
  cloneRepository,
  CloneError,
  gitEnvironment,
  type CloneOptions,
} from '../src/ingestion/git-clone.js';
import {
  cleanupFixtures,
  createFixtureRepo,
  git,
  makeTempDir,
  noise,
} from './helpers/fixture-repo.js';

afterEach(cleanupFixtures);

function options(url: string, overrides: Partial<CloneOptions> = {}): CloneOptions {
  return {
    gitBinary: 'git',
    url,
    ref: null,
    destination: path.join(makeTempDir(), 'clone'),
    timeoutMs: 60_000,
    maxBytes: 50 * 1024 * 1024,
    allowedProtocols: ['file'],
    ...overrides,
  };
}

describe('buildCloneArgs', () => {
  it('makes a shallow single-branch clone without submodules and puts the URL after --', () => {
    const args = buildCloneArgs('https://github.com/a/b.git', 'v1.0', '/tmp/x');
    expect(args).toEqual(
      expect.arrayContaining([
        'clone',
        '--depth',
        '1',
        '--single-branch',
        '--no-recurse-submodules',
        '--no-tags',
      ]),
    );
    expect(args.slice(-3)).toEqual(['--', 'https://github.com/a/b.git', '/tmp/x']);
    expect(args[args.indexOf('--branch') + 1]).toBe('v1.0');
    expect(args.indexOf('--branch')).toBeLessThan(args.indexOf('--'));
  });

  it('only allows https by default and disables credential helpers and symlinks', () => {
    const config = buildCloneArgs('u', null, 'd').filter((_, i, all) => all[i - 1] === '-c');
    expect(config).toEqual(
      expect.arrayContaining([
        'protocol.allow=never',
        'protocol.https.allow=always',
        'credential.helper=',
        'core.symlinks=false',
      ]),
    );
    expect(config).not.toContain('protocol.file.allow=always');
  });

  it('omits --branch when no ref is given', () => {
    expect(buildCloneArgs('u', null, 'd')).not.toContain('--branch');
  });
});

describe('gitEnvironment', () => {
  it('disables every interactive prompt', () => {
    expect(gitEnvironment({ PATH: 'x' })).toMatchObject({
      PATH: 'x',
      GIT_TERMINAL_PROMPT: '0',
      GCM_INTERACTIVE: 'never',
      GIT_LFS_SKIP_SMUDGE: '1',
    });
  });
});

describe('classifyCloneFailure', () => {
  it.each([
    ['fatal: Remote branch nope not found in upstream origin', 'ref_not_found'],
    ['remote: Repository not found.\nfatal: repository not found', 'repository_not_found'],
    [
      "fatal: could not read Username for 'https://github.com': terminal prompts disabled",
      'repository_not_found',
    ],
    ['fatal: unable to access: Could not resolve host: github.com', 'network_error'],
    ['fatal: something odd', 'clone_failed'],
  ])('%s -> %s', (stderr, code) => {
    expect(classifyCloneFailure(stderr, 'nope').code).toBe(code);
  });
});

describe('cloneRepository (local fixture repos)', () => {
  it('clones the default branch at depth 1 and reports the commit', async () => {
    const repo = createFixtureRepo({ 'README.md': '# hi\n', 'src/index.ts': 'export {};\n' });
    git(repo.dir, ['commit', '-q', '--allow-empty', '-m', 'second']);
    const opts = options(repo.url);

    const result = await cloneRepository(opts);

    expect(result.resolvedRef).toBe('main');
    expect(result.commitSha).toBe(git(repo.dir, ['rev-parse', 'HEAD']));
    expect(fs.readFileSync(path.join(opts.destination, 'src', 'index.ts'), 'utf8')).toBe(
      'export {};\n',
    );
    expect(git(opts.destination, ['rev-list', '--count', 'HEAD'])).toBe('1');
  });

  it('checks out a requested branch or tag', async () => {
    const repo = createFixtureRepo({ 'a.txt': 'main\n' });
    git(repo.dir, ['tag', 'v1.0']);
    git(repo.dir, ['checkout', '-q', '-b', 'feature/x']);
    fs.writeFileSync(path.join(repo.dir, 'a.txt'), 'feature\n');
    git(repo.dir, ['commit', '-qam', 'feature']);

    const branch = options(repo.url, { ref: 'feature/x' });
    expect((await cloneRepository(branch)).resolvedRef).toBe('feature/x');
    expect(fs.readFileSync(path.join(branch.destination, 'a.txt'), 'utf8')).toBe('feature\n');

    const tag = options(repo.url, { ref: 'v1.0' });
    expect((await cloneRepository(tag)).resolvedRef).toBe('v1.0');
    expect(fs.readFileSync(path.join(tag.destination, 'a.txt'), 'utf8')).toBe('main\n');
  });

  it('reports a missing ref as ref_not_found', async () => {
    const repo = createFixtureRepo({ 'a.txt': 'x' });
    await expect(
      cloneRepository(options(repo.url, { ref: 'does-not-exist' })),
    ).rejects.toMatchObject({
      code: 'ref_not_found',
    });
  });

  it('reports a missing repository as repository_not_found or clone_failed, never success', async () => {
    const missing = createFixtureRepo({ 'a.txt': 'x' });
    const url = `${missing.url}-does-not-exist`;
    const error = await cloneRepository(options(url)).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CloneError);
  });

  it('refuses protocols that are not allowed', async () => {
    const repo = createFixtureRepo({ 'a.txt': 'x' });
    await expect(
      cloneRepository(options(repo.url, { allowedProtocols: ['https'] })),
    ).rejects.toBeInstanceOf(CloneError);
  });

  it('stops repositories over the size limit', async () => {
    const repo = createFixtureRepo({ 'big.bin': noise(400 * 1024) });
    await expect(
      cloneRepository(options(repo.url, { maxBytes: 100 * 1024 })),
    ).rejects.toMatchObject({
      code: 'repository_too_large',
    });
  });

  it('stops clones that exceed the timeout', async () => {
    const repo = createFixtureRepo({ 'a.txt': 'x' });
    await expect(cloneRepository(options(repo.url, { timeoutMs: 1 }))).rejects.toMatchObject({
      code: 'clone_timeout',
    });
  });

  it.skipIf(process.platform === 'win32')(
    'stops on time even when a helper process keeps the output pipe open',
    async () => {
      // A fake git that starts a helper in its own session (so the process-group kill misses it,
      // like a helper Windows' taskkill misses) holding stderr open. Waiting for every pipe to
      // close would hang until the helper ends; the clone must still stop at its time limit.
      const dir = makeTempDir();
      const fakeGit = path.join(dir, 'fake-git');
      fs.writeFileSync(fakeGit, '#!/bin/sh\nsetsid sleep 20 >&2 &\nexec sleep 20\n', {
        mode: 0o755,
      });
      const started = Date.now();
      await expect(
        cloneRepository(options('file:///nowhere', { gitBinary: fakeGit, timeoutMs: 300 })),
      ).rejects.toMatchObject({ code: 'clone_timeout' });
      expect(Date.now() - started).toBeLessThan(8_000);
    },
  );

  it('honours cancellation', async () => {
    const repo = createFixtureRepo({ 'a.txt': 'x' });
    const controller = new AbortController();
    controller.abort();
    await expect(
      cloneRepository(options(repo.url, { signal: controller.signal })),
    ).rejects.toMatchObject({
      code: 'clone_cancelled',
    });
  });

  it('reports a missing git binary as git_unavailable', async () => {
    const repo = createFixtureRepo({ 'a.txt': 'x' });
    await expect(
      cloneRepository(options(repo.url, { gitBinary: 'definitely-not-git-xyz' })),
    ).rejects.toMatchObject({
      code: 'git_unavailable',
    });
  });

  it('does not fetch submodules', async () => {
    const sub = createFixtureRepo({ 'inside-submodule.txt': 'secret' });
    const subCommit = git(sub.dir, ['rev-parse', 'HEAD']);
    const repo = createFixtureRepo({ 'README.md': '# parent' });
    // Record the submodule the way `git submodule add` leaves it in the parent (.gitmodules plus a
    // gitlink), without the nested clone that command runs: that clone is slow on Windows and
    // could wait on a credential helper.
    fs.writeFileSync(
      path.join(repo.dir, '.gitmodules'),
      `[submodule "vendored"]\n\tpath = vendored\n\turl = ${sub.url}\n`,
    );
    git(repo.dir, ['add', '.gitmodules']);
    git(repo.dir, ['update-index', '--add', '--cacheinfo', `160000,${subCommit},vendored`]);
    git(repo.dir, ['commit', '-qm', 'add submodule']);
    const opts = options(repo.url);

    await cloneRepository(opts);

    expect(fs.existsSync(path.join(opts.destination, '.gitmodules'))).toBe(true);
    expect(fs.existsSync(path.join(opts.destination, 'vendored', 'inside-submodule.txt'))).toBe(
      false,
    );
  });
});
