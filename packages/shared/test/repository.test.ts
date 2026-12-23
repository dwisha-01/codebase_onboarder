import { describe, expect, it } from 'vitest';
import {
  AnalyzeRequestSchema,
  parsePullRequestUrl,
  parseGitHubUrl,
  RepositoryInputValidationError,
  validateRef,
} from '../src/index.js';

describe('parseGitHubUrl', () => {
  it.each([
    ['https://github.com/expressjs/express', 'expressjs', 'express'],
    ['https://github.com/expressjs/express/', 'expressjs', 'express'],
    ['https://github.com/expressjs/express.git', 'expressjs', 'express'],
    ['  https://github.com/vercel/next.js  ', 'vercel', 'next.js'],
    ['https://github.com/a-b/c_d-e.f', 'a-b', 'c_d-e.f'],
  ])('accepts %s', (input, owner, name) => {
    expect(parseGitHubUrl(input)).toEqual({
      owner,
      name,
      url: `https://github.com/${owner}/${name}`,
    });
  });

  it.each([
    ['path traversal', 'https://github.com/a/b/../../evil'],
    ['traversal as owner', 'https://github.com/../evil'],
    ['dot-dot as name', 'https://github.com/a/..'],
    ['dot as name', 'https://github.com/a/.'],
    ['encoded traversal', 'https://github.com/a/%2e%2e'],
    ['extra path segments', 'https://github.com/a/b/tree/main'],
    ['http', 'http://github.com/a/b'],
    ['other host', 'https://gitlab.com/a/b'],
    ['look-alike host', 'https://github.com.evil.com/a/b'],
    ['subdomain', 'https://www.github.com/a/b'],
    ['user info', 'https://user@github.com/a/b'],
    ['port', 'https://github.com:443/a/b'],
    ['query string', 'https://github.com/a/b?x=1'],
    ['fragment', 'https://github.com/a/b#readme'],
    ['ssh', 'git@github.com:a/b.git'],
    ['file url', 'file:///etc/passwd'],
    ['option injection', '--upload-pack=evil'],
    ['owner with leading hyphen', 'https://github.com/-a/b'],
    ['owner with double hyphen', 'https://github.com/a--b/c'],
    ['owner too long', `https://github.com/${'a'.repeat(40)}/b`],
    ['space in name', 'https://github.com/a/b c'],
    ['backslash', 'https://github.com/a\\b/c'],
    ['empty', ''],
  ])('rejects %s', (_label, input) => {
    expect(() => parseGitHubUrl(input)).toThrow(RepositoryInputValidationError);
  });
});

describe('validateRef', () => {
  it.each(['main', 'v1.2.3', 'release/2024-01', 'feature/foo_bar', 'a'])('accepts %s', (ref) => {
    expect(validateRef(ref)).toBe(ref);
  });

  it.each([
    ['spaces', 'my branch'],
    ['leading hyphen', '-main'],
    ['option-like', '--upload-pack=x'],
    ['double dot', 'a..b'],
    ['traversal', '../../etc'],
    ['leading slash', '/main'],
    ['trailing slash', 'main/'],
    ['double slash', 'a//b'],
    ['trailing dot', 'main.'],
    ['lock suffix', 'main.lock'],
    ['hidden component', 'a/.b'],
    ['reflog syntax', 'main@{1}'],
    ['tilde', 'main~1'],
    ['colon', 'a:b'],
    ['backslash', 'a\\b'],
    ['too long', 'a'.repeat(256)],
    ['empty', '   '],
  ])('rejects %s', (_label, ref) => {
    expect(() => validateRef(ref)).toThrow(/Invalid branch or tag/);
  });
});

describe('AnalyzeRequestSchema', () => {
  it('accepts a URL with or without a ref', () => {
    expect(AnalyzeRequestSchema.safeParse({ url: 'https://github.com/a/b' }).success).toBe(true);
    expect(
      AnalyzeRequestSchema.safeParse({ url: 'https://github.com/a/b', ref: 'v1.0' }).success,
    ).toBe(true);
    expect(AnalyzeRequestSchema.safeParse({ url: 'https://github.com/a/b', ref: '' }).success).toBe(
      true,
    );
  });

  it('reports url and ref problems on their own fields', () => {
    const result = AnalyzeRequestSchema.safeParse({
      url: 'https://github.com/a/b/../../evil',
      ref: 'has spaces',
    });
    expect(result.success).toBe(false);
    const paths = result.error!.issues.map((issue) => issue.path.join('.'));
    expect(paths).toEqual(expect.arrayContaining(['url', 'ref']));
  });
});

describe('parsePullRequestUrl', () => {
  it('accepts github.com pull request links, with or without a tab after them', () => {
    expect(parsePullRequestUrl('https://github.com/expressjs/express/pull/5678')).toEqual({
      owner: 'expressjs',
      name: 'express',
      number: 5678,
    });
    expect(parsePullRequestUrl('https://github.com/a/b/pull/1/files?diff=split#x')).toMatchObject({
      number: 1,
    });
    expect(parsePullRequestUrl(' https://www.github.com/a/b.js/pull/2/ ')).toMatchObject({
      name: 'b.js',
    });
  });
  it('rejects other hosts, other pages and tricks', () => {
    for (const bad of [
      'http://github.com/a/b/pull/1',
      'https://gitlab.com/a/b/pull/1',
      'https://github.com.evil.io/a/b/pull/1',
      'https://user@github.com/a/b/pull/1',
      'https://github.com/a/b/issues/1',
      'https://github.com/a/b/pull/x',
      'https://github.com/a/../pull/1',
      'not a url',
    ])
      expect(parsePullRequestUrl(bad)).toBeNull();
  });
});
