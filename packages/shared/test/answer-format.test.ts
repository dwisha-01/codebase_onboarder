import { describe, expect, it } from 'vitest';
import { parseAnswer, parseInline } from '../src/answer-format.js';

describe('parseInline', () => {
  it('splits code spans and citations, leaving HTML as text', () => {
    expect(parseInline('Calls `writeRow` [SOURCE 2] and <b>x</b> [source 10].')).toEqual([
      { type: 'text', value: 'Calls ' },
      { type: 'code', value: 'writeRow' },
      { type: 'text', value: ' ' },
      { type: 'citation', n: 2 },
      { type: 'text', value: ' and <b>x</b> ' },
      { type: 'citation', n: 10 },
      { type: 'text', value: '.' },
    ]);
  });
});

describe('parseAnswer', () => {
  it('builds paragraphs and lists with continuation lines', () => {
    const blocks = parseAnswer(
      'First line\nsame paragraph.\n\n- one [SOURCE 1]\n  continued\n2. two\n\nEnd.',
    );
    expect(blocks.map((b) => b.type)).toEqual(['paragraph', 'list', 'paragraph']);
    expect(blocks[0]).toEqual({
      type: 'paragraph',
      parts: [{ type: 'text', value: 'First line same paragraph.' }],
    });
    expect(blocks[1]).toEqual({
      type: 'list',
      items: [
        [
          { type: 'text', value: 'one ' },
          { type: 'citation', n: 1 },
          { type: 'text', value: '\ncontinued' },
        ],
        [{ type: 'text', value: 'two' }],
      ],
    });
  });
});
