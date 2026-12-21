import type { RetrievedChunk } from '@onboarder/shared';
import type { Db } from '../db/database.js';
import { l2Normalize, type EmbeddingProvider } from '../providers/embedding.js';
import { IndexStore, splitIdentifier, type ChunkRow } from './index-store.js';

/** Standard reciprocal-rank-fusion constant (Cormack et al.); damps the influence of top ranks. */
export const RRF_K = 60;

export interface RankedHit {
  chunkId: number;
  rank: number;
}

/** Merges ranked lists: score = sum over lists of 1 / (k + rank). Ties keep first-list order. */
export function reciprocalRankFusion(lists: RankedHit[][], k = RRF_K): Map<number, number> {
  const scores = new Map<number, number>();
  for (const list of lists) {
    for (const hit of list)
      scores.set(hit.chunkId, (scores.get(hit.chunkId) ?? 0) + 1 / (k + hit.rank));
  }
  return scores;
}

const STOPWORDS = new Set(
  (
    'a an and are as at be by can do does for from how i if in into is it its me my of on or ' +
    'please show tell that the their them then there these this to use used uses using was what ' +
    'when where which who why will with you your about explain work works repository repo code file files'
  ).split(' '),
);

/**
 * FTS5 MATCH expression for a natural-language question: every meaningful word and identifier
 * part, each double-quoted (so FTS syntax characters in the question cannot break the query), OR-ed.
 */
export function keywordQuery(question: string): string | null {
  const terms = new Set<string>();
  for (const match of question.matchAll(/[A-Za-z_$][A-Za-z0-9_$]*/g)) {
    const word = match[0];
    const parts = [word, ...splitIdentifier(word).split(' ')];
    for (const part of parts) {
      const lower = part.toLowerCase();
      if (lower.length < 2 || STOPWORDS.has(lower)) continue;
      terms.add(lower);
    }
  }
  if (terms.size === 0) return null;
  return [...terms]
    .slice(0, 24)
    .map((t) => `"${t.replace(/"/g, '""')}"`)
    .join(' OR ');
}

interface VectorIndex {
  chunkIds: number[];
  dims: number;
  matrix: Float32Array;
}

export interface RetrieveOptions {
  limit: number;
  /** How many hits each list contributes before fusion. */
  candidates?: number;
  signal?: AbortSignal;
}

export interface RetrievalHit extends RetrievedChunk {
  chunk: ChunkRow;
}

/**
 * Hybrid retrieval over one analysis: cosine similarity over chunk vectors plus BM25 over the
 * chunk keyword index, merged with reciprocal rank fusion. Vectors are loaded once per analysis
 * into one contiguous matrix and scanned brute force (fine for the 20k-chunk cap).
 */
export class Retriever {
  private readonly cache = new Map<string, VectorIndex>();
  private readonly store: IndexStore;

  constructor(
    private readonly db: Db,
    private readonly provider: EmbeddingProvider,
    private readonly maxCachedAnalyses = 3,
  ) {
    this.store = new IndexStore(db);
  }

  invalidate(id: string): void {
    this.cache.delete(id);
  }

  private vectorIndex(id: string): VectorIndex {
    const cached = this.cache.get(id);
    if (cached) {
      this.cache.delete(id);
      this.cache.set(id, cached); // most recently used last
      return cached;
    }
    const rows = this.store.vectors(id, this.provider.id);
    const dims = this.provider.dimensions;
    const matrix = new Float32Array(rows.length * dims);
    rows.forEach((row, i) => {
      if (row.vector.length !== dims) {
        throw new Error(`Stored vector has ${row.vector.length} dimensions, expected ${dims}.`);
      }
      matrix.set(l2Normalize(row.vector), i * dims);
    });
    const index = { chunkIds: rows.map((r) => r.chunkId), dims, matrix };
    this.cache.set(id, index);
    while (this.cache.size > this.maxCachedAnalyses) {
      this.cache.delete(this.cache.keys().next().value!);
    }
    return index;
  }

  async vectorSearch(
    id: string,
    query: string,
    limit: number,
    signal?: AbortSignal,
  ): Promise<{ chunkId: number; similarity: number }[]> {
    const index = this.vectorIndex(id);
    if (index.chunkIds.length === 0) return [];
    const [raw] = await this.provider.embed([query], { signal });
    const q = l2Normalize(raw!);
    const scores = new Float32Array(index.chunkIds.length);
    for (let row = 0; row < index.chunkIds.length; row++) {
      let dot = 0;
      const offset = row * index.dims;
      for (let d = 0; d < index.dims; d++) dot += q[d]! * index.matrix[offset + d]!;
      scores[row] = dot;
    }
    return [...scores.keys()]
      .sort((a, b) => scores[b]! - scores[a]! || index.chunkIds[a]! - index.chunkIds[b]!)
      .slice(0, limit)
      .map((row) => ({ chunkId: index.chunkIds[row]!, similarity: scores[row]! }));
  }

  keywordSearch(id: string, query: string, limit: number): { chunkId: number; bm25: number }[] {
    const match = keywordQuery(query);
    if (!match) return [];
    // Column weights: content 1, symbol 4, path 2.
    return (
      this.db
        .prepare(
          `SELECT chunk_id AS chunkId, bm25(chunk_search, 1.0, 4.0, 2.0) AS rank FROM chunk_search
           WHERE chunk_search MATCH ? AND analysis_id = ? ORDER BY rank LIMIT ?`,
        )
        .all(match, id, limit) as { chunkId: number; rank: number }[]
    ).map((r) => ({ chunkId: r.chunkId, bm25: -r.rank }));
  }

  async retrieve(id: string, query: string, options: RetrieveOptions): Promise<RetrievalHit[]> {
    const candidates = options.candidates ?? Math.max(30, options.limit * 3);
    const vector = await this.vectorSearch(id, query, candidates, options.signal);
    const keyword = this.keywordSearch(id, query, candidates);
    const vectorRank = new Map(vector.map((h, i) => [h.chunkId, i + 1]));
    const similarity = new Map(vector.map((h) => [h.chunkId, h.similarity]));
    const keywordRank = new Map(keyword.map((h, i) => [h.chunkId, i + 1]));
    const fused = reciprocalRankFusion([
      vector.map((h, i) => ({ chunkId: h.chunkId, rank: i + 1 })),
      keyword.map((h, i) => ({ chunkId: h.chunkId, rank: i + 1 })),
    ]);
    const ordered = [...fused.entries()]
      .sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .slice(0, options.limit);
    const rows = this.store.chunksById(ordered.map(([chunkId]) => chunkId));
    return ordered.flatMap(([chunkId, score]) => {
      const chunk = rows.get(chunkId);
      if (!chunk) return [];
      return [
        {
          chunkId,
          path: chunk.path,
          startLine: chunk.startLine,
          endLine: chunk.endLine,
          chunkType: chunk.chunkType,
          symbol: chunk.symbol,
          language: chunk.language,
          score,
          vectorRank: vectorRank.get(chunkId) ?? null,
          keywordRank: keywordRank.get(chunkId) ?? null,
          similarity: similarity.get(chunkId) ?? null,
          preview: chunk.content.split('\n').slice(0, 12).join('\n').slice(0, 800),
          chunk,
        },
      ];
    });
  }
}
