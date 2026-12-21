/** One inline piece of an answer: plain text, `code`, or a [SOURCE n] citation. */
export type AnswerPart =
  | { type: 'text'; value: string }
  | { type: 'code'; value: string }
  | { type: 'citation'; n: number };

export type AnswerBlock =
  { type: 'paragraph'; parts: AnswerPart[] } | { type: 'list'; items: AnswerPart[][] };

/** Splits one line into text, inline code and citations. Text is never interpreted as HTML. */
export function parseInline(line: string): AnswerPart[] {
  const parts: AnswerPart[] = [];
  const pattern = /`([^`\n]+)`|\[\s*SOURCE\s+(\d+)\s*\]/gi;
  let cursor = 0;
  for (const match of line.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > cursor) parts.push({ type: 'text', value: line.slice(cursor, index) });
    if (match[1] !== undefined) parts.push({ type: 'code', value: match[1] });
    else parts.push({ type: 'citation', n: Number(match[2]) });
    cursor = index + match[0].length;
  }
  if (cursor < line.length) parts.push({ type: 'text', value: line.slice(cursor) });
  return parts;
}

/**
 * A deliberately small Markdown subset for model answers: paragraphs, "-"/"*"/"1." lists
 * (indented continuation lines join the item), inline code and citations.
 */
export function parseAnswer(text: string): AnswerBlock[] {
  const blocks: AnswerBlock[] = [];
  let paragraph: string[] = [];
  let list: string[] | null = null;
  const flushParagraph = () => {
    if (paragraph.length)
      blocks.push({ type: 'paragraph', parts: parseInline(paragraph.join(' ')) });
    paragraph = [];
  };
  const flushList = () => {
    if (list?.length) blocks.push({ type: 'list', items: list.map(parseInline) });
    list = null;
  };
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    const item = /^\s*(?:[-*]|\d+[.)])\s+(.*)$/.exec(line);
    if (item) {
      flushParagraph();
      list ??= [];
      list.push(item[1]!);
    } else if (line.trim() === '') {
      flushParagraph();
      flushList();
    } else if (list && /^\s{2,}/.test(raw)) {
      list[list.length - 1] += `\n${line.trim()}`;
    } else {
      flushList();
      paragraph.push(line.trim());
    }
  }
  flushParagraph();
  flushList();
  return blocks;
}
