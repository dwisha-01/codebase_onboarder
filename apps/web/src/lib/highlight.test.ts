import { describe, expect, it } from 'vitest';
import { highlightLines, splitHighlightedLines } from './highlight';

describe('splitHighlightedLines', () => {
  it('closes and reopens spans that cross line breaks', () => {
    const html = 'a<span class="hljs-string">"x\ny"</span>b\nc';
    expect(splitHighlightedLines(html)).toEqual([
      'a<span class="hljs-string">"x</span>',
      '<span class="hljs-string">y"</span>b',
      'c',
    ]);
  });
});

describe('highlightLines', () => {
  it('highlights known languages and escapes HTML', () => {
    const result = highlightLines('const x = "<b>";\nlet y = 1;', 'TypeScript');
    expect(result.highlighted).toBe(true);
    expect(result.lines).toHaveLength(2);
    expect(result.lines[0]).toContain('&lt;b&gt;');
    expect(result.lines[0]).not.toContain('<b>');
  });
  it('falls back to escaped plain text for unknown languages and huge files', () => {
    expect(highlightLines('<script>', null)).toEqual({
      lines: ['&lt;script&gt;'],
      highlighted: false,
    });
    const big = highlightLines('x\n'.repeat(9000), 'TypeScript');
    expect(big.highlighted).toBe(false);
    expect(big.lines.length).toBe(9001);
  });
});
