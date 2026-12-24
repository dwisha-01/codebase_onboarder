import { initialLineCount, LINE_STEP, scrollIndexFor, splitLines } from '@/lib/code-lines';

describe('code viewer lines', () => {
  it('splits text without an extra empty last line', () => {
    expect(splitLines('a\nb\n')).toEqual(['a', 'b']);
    expect(splitLines('a\r\nb')).toEqual(['a', 'b']);
    expect(splitLines('')).toEqual([]);
    expect(splitLines('\n')).toEqual(['']);
  });

  it('caps a large file at one step, unless a linked range is further down', () => {
    expect(initialLineCount(10_000)).toBe(LINE_STEP);
    expect(initialLineCount(100)).toBe(100);
    expect(initialLineCount(10_000, 900)).toBe(940);
  });

  it('scrolls so a linked range starts near the top', () => {
    expect(scrollIndexFor(undefined, 400)).toBe(0);
    expect(scrollIndexFor(2, 400)).toBe(0);
    expect(scrollIndexFor(100, 400)).toBe(96);
    expect(scrollIndexFor(1000, 400)).toBe(399);
  });
});
