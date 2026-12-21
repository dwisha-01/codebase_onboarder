import type { SearchResponse } from '@onboarder/shared';
import { describe, expect, it } from 'vitest';
import { flattenResults, markRanges } from './search';

describe('markRanges', () => {
  it('marks match ranges, tolerating overlaps and out-of-range ends', () => {
    expect(markRanges('hello world', [[6, 11]])).toEqual([
      { text: 'hello ', mark: false },
      { text: 'world', mark: true },
    ]);
    expect(
      markRanges('aaaa', [
        [2, 3],
        [0, 2],
        [1, 3],
      ]),
    ).toEqual([
      { text: 'aa', mark: true },
      { text: 'a', mark: true },
      { text: 'a', mark: false },
    ]);
    expect(markRanges('abc', [[1, 99]])).toEqual([
      { text: 'a', mark: false },
      { text: 'bc', mark: true },
    ]);
    expect(markRanges('abc', [])).toEqual([{ text: 'abc', mark: false }]);
  });
});

describe('flattenResults', () => {
  const data: SearchResponse = {
    query: 'app',
    message: null,
    pathMatches: [{ path: 'src/app.ts', language: 'TypeScript', role: 'app' }],
    contentMatches: [
      {
        path: 'src/app.ts',
        language: 'TypeScript',
        role: 'app',
        score: 1,
        lines: [
          { line: 1, text: 'app', ranges: [[0, 3]] },
          { line: 5, text: 'app()', ranges: [[0, 3]] },
        ],
      },
      {
        path: 'test/app.test.py',
        language: 'Python',
        role: 'test',
        score: 0.5,
        lines: [{ line: 2, text: 'app', ranges: [[0, 3]] }],
      },
    ],
  };
  it('lists path matches first, then lines with a header on the first line of each file', () => {
    const results = flattenResults(data, { language: '', role: '' });
    expect(results.map((r) => [r.kind, r.path, r.line ?? null, r.firstOfFile])).toEqual([
      ['path', 'src/app.ts', null, false],
      ['line', 'src/app.ts', 1, true],
      ['line', 'src/app.ts', 5, false],
      ['line', 'test/app.test.py', 2, true],
    ]);
  });
  it('filters by language and role', () => {
    expect(flattenResults(data, { language: 'Python', role: '' }).map((r) => r.path)).toEqual([
      'test/app.test.py',
    ]);
    expect(flattenResults(data, { language: '', role: 'app' })).toHaveLength(3);
  });
});
