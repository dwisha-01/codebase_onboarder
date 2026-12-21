import { describe, expect, it } from 'vitest';
import { fileHref, parseFileDeepLink, parseLineRange } from './deep-link';

describe('parseLineRange', () => {
  it('parses a line or a range', () => {
    expect(parseLineRange('12')).toEqual({ start: 12, end: 12 });
    expect(parseLineRange('12-20')).toEqual({ start: 12, end: 20 });
    expect(parseLineRange(' 20 - 12 ')).toEqual({ start: 12, end: 20 });
  });
  it.each([null, undefined, '', '0', '-3', 'abc', '1-x', '1,2', '12-', '99999999999'])(
    'ignores %j',
    (value) => {
      expect(parseLineRange(value)).toBeNull();
    },
  );
});

describe('parseFileDeepLink', () => {
  it('reads path and line from the query string', () => {
    expect(parseFileDeepLink('?path=src/a.ts&line=12-20')).toEqual({
      path: 'src/a.ts',
      range: { start: 12, end: 20 },
    });
    expect(parseFileDeepLink('path=src%2Fdir%20x%2Fb.py&line=3')).toEqual({
      path: 'src/dir x/b.py',
      range: { start: 3, end: 3 },
    });
    expect(parseFileDeepLink('?path=README.md')).toEqual({ path: 'README.md', range: null });
    expect(parseFileDeepLink('')).toEqual({ path: null, range: null });
  });
  it.each(['../etc/passwd', '/etc/passwd', 'C:\\Windows\\win.ini', 'src\\a.ts', 'a/../../b'])(
    'rejects the unsafe path %j',
    (path) => {
      expect(parseFileDeepLink(`?path=${encodeURIComponent(path)}&line=1`)).toEqual({
        path: null,
        range: null,
      });
    },
  );
  it('rejects encoded dot segments in the raw query', () => {
    expect(parseFileDeepLink('?path=%2e%2e/x&line=1')).toEqual({ path: null, range: null });
    expect(parseFileDeepLink('?path=src/%2E%2E/%2E%2E/x')).toEqual({ path: null, range: null });
  });
  it('keeps the file but drops a malformed line', () => {
    expect(parseFileDeepLink('?path=a.ts&line=oops')).toEqual({ path: 'a.ts', range: null });
  });
});

describe('fileHref', () => {
  it('builds links that round-trip through the parser', () => {
    const href = fileHref('abc', 'src/my file#1.ts', { start: 12, end: 20 });
    expect(href).toBe('/analysis/abc/files?path=src/my%20file%231.ts&line=12-20');
    expect(parseFileDeepLink(href.split('?')[1]!)).toEqual({
      path: 'src/my file#1.ts',
      range: { start: 12, end: 20 },
    });
    expect(fileHref('abc', 'a.ts', 7)).toBe('/analysis/abc/files?path=a.ts&line=7');
    expect(fileHref('abc', 'a.ts', { start: 7, end: 7 })).toBe(
      '/analysis/abc/files?path=a.ts&line=7',
    );
    expect(fileHref('abc', 'a.ts')).toBe('/analysis/abc/files?path=a.ts');
  });
});
