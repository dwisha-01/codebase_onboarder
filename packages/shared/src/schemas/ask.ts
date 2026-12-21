import { z } from 'zod';
import { RepoPathSchema } from './read.js';

/** How a chunk was cut out of its file. */
export const CHUNK_TYPES = ['symbol', 'module', 'doc_section', 'config_section', 'window'] as const;
export const ChunkTypeSchema = z.enum(CHUNK_TYPES);
export type ChunkType = z.infer<typeof ChunkTypeSchema>;

/**
 * State of the Q&A index (chunks + embeddings) for one analysis.
 * - pending: chunks are not embedded yet (the analysis is still running).
 * - indexing: embeddings are being computed (also after models were downloaded later).
 * - ready: Ask can retrieve evidence.
 * - unavailable: the dashboard works, but Ask cannot run; `reason` says why and how to fix it.
 */
export const AskIndexStateSchema = z.enum(['pending', 'indexing', 'ready', 'unavailable']);
export type AskIndexState = z.infer<typeof AskIndexStateSchema>;

export const AskIndexStatusSchema = z.object({
  analysisId: z.string(),
  state: AskIndexStateSchema,
  chunks: z.number().int().nonnegative(),
  embedded: z.number().int().nonnegative(),
  /** Vectors taken from the content-hash cache instead of being recomputed. */
  reusedFromCache: z.number().int().nonnegative(),
  embeddingModel: z.string().nullable(),
  reason: z
    .object({ code: z.string(), message: z.string(), fixCommand: z.string().nullable() })
    .nullable(),
  updatedAt: z.string().nullable(),
});
export type AskIndexStatus = z.infer<typeof AskIndexStatusSchema>;

export const SemanticSearchQuerySchema = z.object({
  q: z.string().trim().min(1, 'Enter a query.').max(500),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});
export type SemanticSearchQuery = z.infer<typeof SemanticSearchQuerySchema>;

export const RetrievedChunkSchema = z.object({
  chunkId: z.number().int(),
  path: RepoPathSchema,
  startLine: z.number().int().positive(),
  endLine: z.number().int().positive(),
  chunkType: ChunkTypeSchema,
  symbol: z.string().nullable(),
  language: z.string().nullable(),
  /** Reciprocal-rank-fusion score (higher is better). */
  score: z.number(),
  /** Rank in the vector list and in the BM25 list (1-based), or null when absent from that list. */
  vectorRank: z.number().int().positive().nullable(),
  keywordRank: z.number().int().positive().nullable(),
  /** Cosine similarity between the query and the chunk, when it was in the vector list. */
  similarity: z.number().nullable(),
  preview: z.string(),
});
export type RetrievedChunk = z.infer<typeof RetrievedChunkSchema>;

export const SemanticSearchResponseSchema = z.object({
  query: z.string(),
  results: z.array(RetrievedChunkSchema),
  embeddingModel: z.string(),
  note: z.string(),
});
export type SemanticSearchResponse = z.infer<typeof SemanticSearchResponseSchema>;
