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
  /** Chunks searched by keyword only, without a vector (test code, very short chunks). */
  keywordOnly: z.number().int().nonnegative(),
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

// --- Ask (Phase 8) ---------------------------------------------------------------------------

export const ASK_INTENTS = [
  'code_explanation',
  'symbol_lookup',
  'architecture',
  'dependency',
  'execution_flow',
  'change_impact',
] as const;
export const AskIntentSchema = z.enum(ASK_INTENTS);
export type AskIntent = z.infer<typeof AskIntentSchema>;

/** The exact sentence returned when nothing in the repository supports an answer. */
export const INSUFFICIENT_EVIDENCE_ANSWER =
  'The available repository evidence is insufficient to answer this question.';

export const AskRequestSchema = z.object({
  question: z.string().trim().min(3, 'Ask a question of at least 3 characters.').max(1000),
  /** Continue an earlier conversation (follow-up questions). Omit to start a new one. */
  conversationId: z.uuid().optional(),
});
export type AskRequest = z.infer<typeof AskRequestSchema>;

/**
 * One numbered piece of evidence the answer may cite as [SOURCE n]: a code chunk, or a fact
 * derived by static analysis (graph edges, architecture signals, impact paths).
 */
export const AskSourceSchema = z.object({
  n: z.number().int().positive(),
  kind: z.enum(['code', 'analysis']),
  label: z.string(),
  path: RepoPathSchema.nullable(),
  startLine: z.number().int().positive().nullable(),
  endLine: z.number().int().positive().nullable(),
  symbol: z.string().nullable(),
  chunkType: ChunkTypeSchema.nullable(),
  /** Retrieval score (reciprocal rank fusion) for code; null for analysis facts. */
  score: z.number().nullable(),
  /** Files an analysis fact is about (each opens in the Files tab). */
  relatedPaths: z.array(RepoPathSchema),
});
export type AskSource = z.infer<typeof AskSourceSchema>;

export const ValidationIssueSchema = z.object({
  kind: z.enum(['no_citations', 'unknown_source', 'unsupported_path', 'unsupported_identifier']),
  detail: z.string(),
});
export type ValidationIssue = z.infer<typeof ValidationIssueSchema>;

/**
 * validated: every citation exists and every named path/identifier appears in the cited evidence.
 * partial: citations exist, but some named items are not in the cited evidence (paraphrase, labelled).
 * rejected: no or invalid citations, or mostly unsupported names; excerpts are returned instead.
 * not_applicable: nothing was generated (insufficient evidence, model missing, generation failed).
 */
export const ValidationStatusSchema = z.enum([
  'validated',
  'partial',
  'rejected',
  'not_applicable',
]);
export type ValidationStatus = z.infer<typeof ValidationStatusSchema>;

export const AnswerValidationSchema = z.object({
  status: ValidationStatusSchema,
  issues: z.array(ValidationIssueSchema),
  citedSources: z.array(z.number().int().positive()),
  checkedPaths: z.number().int().nonnegative(),
  checkedIdentifiers: z.number().int().nonnegative(),
});
export type AnswerValidation = z.infer<typeof AnswerValidationSchema>;

export const InvestigationStepSchema = z.object({
  label: z.string(),
  detail: z.string(),
});
export type InvestigationStep = z.infer<typeof InvestigationStepSchema>;

export const EvidenceStatusSchema = z.enum(['sufficient', 'limited', 'insufficient']);
export type EvidenceStatus = z.infer<typeof EvidenceStatusSchema>;

export const GenerationInfoSchema = z.object({
  status: z.enum([
    'completed',
    'timeout',
    'failed',
    'model_missing',
    'busy',
    'cancelled',
    'skipped',
  ]),
  model: z.string(),
  durationMs: z.number().int().nonnegative(),
  message: z.string().nullable(),
  /** Exact command that fixes a missing model. */
  fixCommand: z.string().nullable(),
});
export type GenerationInfo = z.infer<typeof GenerationInfoSchema>;

export const ExcerptSchema = z.object({
  n: z.number().int().positive(),
  path: RepoPathSchema,
  startLine: z.number().int().positive(),
  endLine: z.number().int().positive(),
  text: z.string(),
});
export type Excerpt = z.infer<typeof ExcerptSchema>;

export const AskResponseSchema = z.object({
  conversationId: z.uuid(),
  question: z.string(),
  answer: z.string(),
  /** generated: model answer (validated or partial). extractive: excerpts only. insufficient: no evidence. */
  mode: z.enum(['generated', 'extractive', 'insufficient']),
  intent: AskIntentSchema,
  evidenceStatus: EvidenceStatusSchema,
  sources: z.array(AskSourceSchema),
  excerpts: z.array(ExcerptSchema),
  validation: AnswerValidationSchema,
  steps: z.array(InvestigationStepSchema),
  generation: GenerationInfoSchema,
  note: z.string(),
});
export type AskResponse = z.infer<typeof AskResponseSchema>;

/** Server-sent events of POST /api/repositories/:id/ask/stream, in order: step*, sources, token*, final | error. */
export const AskEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('step'), step: InvestigationStepSchema }),
  z.object({
    type: z.literal('sources'),
    intent: AskIntentSchema,
    sources: z.array(AskSourceSchema),
  }),
  z.object({ type: z.literal('token'), text: z.string() }),
  z.object({ type: z.literal('final'), response: AskResponseSchema }),
  z.object({
    type: z.literal('error'),
    error: z.object({ code: z.string(), message: z.string(), details: z.unknown().optional() }),
  }),
]);
export type AskEvent = z.infer<typeof AskEventSchema>;

export const ConversationParamsSchema = z.object({ id: z.uuid(), conversationId: z.uuid() });

export const ConversationResponseSchema = z.object({
  conversationId: z.uuid(),
  analysisId: z.string(),
  expiresAt: z.string(),
  turns: z.array(AskResponseSchema),
});
export type ConversationResponse = z.infer<typeof ConversationResponseSchema>;
