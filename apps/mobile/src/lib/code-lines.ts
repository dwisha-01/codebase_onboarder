/** Lines shown at first and added by each "Show more". */
export const LINE_STEP = 400;

/** Splits file text into lines (a final newline does not make an extra empty line). */
export function splitLines(text: string): string[] {
  if (text === '') return [];
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

/**
 * How many lines to render at first: one step, or enough to reach a linked range plus some
 * context after it, never more than the file has.
 */
export function initialLineCount(total: number, rangeEnd?: number): number {
  return Math.min(total, Math.max(LINE_STEP, (rangeEnd ?? 0) + 40));
}

/** Index of the line to scroll to so a linked range starts a few lines below the top. */
export function scrollIndexFor(rangeStart: number | undefined, shown: number): number {
  if (!rangeStart) return 0;
  return Math.max(0, Math.min(shown - 1, rangeStart - 4));
}
