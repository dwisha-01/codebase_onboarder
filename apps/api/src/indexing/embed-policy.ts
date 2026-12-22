import { roleOf } from '@onboarder/shared';

/** A file whose only chunk has fewer non-whitespace characters than this is "tiny". */
export const MIN_EMBED_CHARS = 80;

/**
 * Which chunks are indexed by keyword (BM25) only, without an embedding: test code, and tiny
 * files (a barrel, an empty __init__.py). Short functions inside real files are still embedded.
 * Keyword-only chunks stay fully searchable and can still be Ask evidence through the keyword
 * side of hybrid retrieval; they just cost no model time. (Lockfiles, generated and minified
 * files are never chunked at all.)
 */
export function isKeywordOnly(
  chunk: { path: string; content: string },
  kind: string,
  chunksInFile: number,
): boolean {
  if (roleOf(chunk.path, kind) === 'test') return true;
  if (chunksInFile !== 1) return false;
  let count = 0;
  for (const ch of chunk.content) {
    if (!/\s/.test(ch) && ++count >= MIN_EMBED_CHARS) return false;
  }
  return true;
}
