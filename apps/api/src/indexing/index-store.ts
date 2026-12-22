import { createHash } from 'node:crypto';
import type { AskIndexState, AskIndexStatus, ChunkType } from '@onboarder/shared';
import type { Db } from '../db/database.js';
import type { Chunk } from './chunker.js';

/** Characters of a chunk sent to the embedding model (about 1,500 tokens of code). */
export const MAX_EMBED_CHARS = 6000;

export interface ChunkRow {
  id: number;
  path: string;
  startLine: number;
  endLine: number;
  chunkType: ChunkType;
  symbol: string | null;
  language: string | null;
  content: string;
  contentHash: string;
}

/**
 * The exact text that is embedded: a one-line header naming the file and symbol (so "where is X
 * defined" questions match), then the code. Changing this changes every cache key, on purpose.
 */
export function embeddingText(chunk: Pick<Chunk, 'path' | 'symbol' | 'content'>): string {
  const header = `// file: ${chunk.path}${chunk.symbol ? ` | symbol: ${chunk.symbol}` : ''}`;
  return `${header}\n${chunk.content}`.slice(0, MAX_EMBED_CHARS);
}

export function contentHash(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

export function vectorToBlob(vector: Float32Array): Buffer {
  return Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength);
}

export function blobToVector(blob: Buffer): Float32Array {
  // Copy: the Buffer may share a pooled ArrayBuffer at an unaligned offset.
  const copy = new Uint8Array(blob.byteLength);
  copy.set(blob);
  return new Float32Array(copy.buffer);
}

interface IndexRow {
  state: AskIndexState;
  embedding_model: string | null;
  chunks: number;
  embedded: number;
  reused_from_cache: number;
  keyword_only: number;
  reason_code: string | null;
  reason_message: string | null;
  fix_command: string | null;
  updated_at: string;
}

export interface IndexReason {
  code: string;
  message: string;
  fixCommand: string | null;
}

/** All SQL for chunks, the embedding cache and the per-analysis index state. */
export class IndexStore {
  constructor(
    private readonly db: Db,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Replaces the chunks of one analysis (chunk rows + keyword index) in one transaction. */
  saveChunks(id: string, chunks: Chunk[]): void {
    const insertChunk = this.db.prepare(
      `INSERT INTO chunks (analysis_id, path, start_line, end_line, chunk_type, symbol, language, content, content_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertSearch = this.db.prepare(
      `INSERT INTO chunk_search (content, symbol, path, chunk_id, analysis_id) VALUES (?, ?, ?, ?, ?)`,
    );
    this.db.transaction(() => {
      this.deleteChunks(id);
      for (const chunk of chunks) {
        const hash = contentHash(embeddingText(chunk));
        const result = insertChunk.run(
          id,
          chunk.path,
          chunk.startLine,
          chunk.endLine,
          chunk.chunkType,
          chunk.symbol,
          chunk.language,
          chunk.content,
          hash,
        );
        insertSearch.run(
          searchableText(chunk.content),
          // Split identifiers so "getUser" also matches "get user" and "user".
          chunk.symbol ? `${chunk.symbol} ${splitIdentifier(chunk.symbol)}` : '',
          `${chunk.path} ${chunk.path.replace(/[/._-]+/g, ' ')}`,
          Number(result.lastInsertRowid),
          id,
        );
      }
      this.setState(id, 'pending', { chunks: chunks.length, embedded: 0, reused: 0 });
    })();
  }

  deleteChunks(id: string): void {
    this.db.prepare('DELETE FROM chunk_search WHERE analysis_id = ?').run(id);
    this.db.prepare('DELETE FROM chunks WHERE analysis_id = ?').run(id);
  }

  chunks(id: string): ChunkRow[] {
    return (
      this.db
        .prepare(
          `SELECT id, path, start_line, end_line, chunk_type, symbol, language, content, content_hash
           FROM chunks WHERE analysis_id = ? ORDER BY path, start_line`,
        )
        .all(id) as {
        id: number;
        path: string;
        start_line: number;
        end_line: number;
        chunk_type: ChunkType;
        symbol: string | null;
        language: string | null;
        content: string;
        content_hash: string;
      }[]
    ).map(toChunkRow);
  }

  chunksById(ids: number[]): Map<number, ChunkRow> {
    if (ids.length === 0) return new Map();
    const rows = this.db
      .prepare(
        `SELECT id, path, start_line, end_line, chunk_type, symbol, language, content, content_hash
         FROM chunks WHERE id IN (${ids.map(() => '?').join(',')})`,
      )
      .all(...ids) as Parameters<typeof toChunkRow>[0][];
    return new Map(rows.map((row) => [row.id, toChunkRow(row)]));
  }

  /** Hashes of this analysis's chunks that have no vector yet for `modelId`. */
  missingHashes(id: string, modelId: string): string[] {
    return (
      this.db
        .prepare(
          `SELECT DISTINCT c.content_hash AS hash FROM chunks c
           LEFT JOIN embedding_cache e ON e.model_id = ? AND e.content_hash = c.content_hash
           WHERE c.analysis_id = ? AND e.content_hash IS NULL`,
        )
        .all(modelId, id) as { hash: string }[]
    ).map((r) => r.hash);
  }

  distinctHashCount(id: string): number {
    return (
      this.db
        .prepare('SELECT COUNT(DISTINCT content_hash) AS n FROM chunks WHERE analysis_id = ?')
        .get(id) as { n: number }
    ).n;
  }

  saveVectors(modelId: string, entries: { hash: string; vector: Float32Array }[]): void {
    const insert = this.db.prepare(
      `INSERT OR REPLACE INTO embedding_cache (model_id, content_hash, dimensions, vector, created_at) VALUES (?, ?, ?, ?, ?)`,
    );
    const ts = this.now().toISOString();
    this.db.transaction(() => {
      for (const entry of entries)
        insert.run(modelId, entry.hash, entry.vector.length, vectorToBlob(entry.vector), ts);
    })();
  }

  /** Chunk ids and vectors of one analysis for one model, in chunk-id order. */
  vectors(id: string, modelId: string): { chunkId: number; vector: Float32Array }[] {
    return (
      this.db
        .prepare(
          `SELECT c.id AS chunkId, e.vector AS vector FROM chunks c
           JOIN embedding_cache e ON e.model_id = ? AND e.content_hash = c.content_hash
           WHERE c.analysis_id = ? ORDER BY c.id`,
        )
        .all(modelId, id) as { chunkId: number; vector: Buffer }[]
    ).map((r) => ({ chunkId: r.chunkId, vector: blobToVector(r.vector) }));
  }

  /** Removes cached vectors no chunk refers to any more (after analyses are deleted). */
  pruneCache(): number {
    return this.db
      .prepare(
        `DELETE FROM embedding_cache WHERE content_hash NOT IN (SELECT DISTINCT content_hash FROM chunks)`,
      )
      .run().changes;
  }

  setState(
    id: string,
    state: AskIndexState,
    values: {
      chunks?: number;
      embedded?: number;
      reused?: number;
      keywordOnly?: number;
      model?: string | null;
      reason?: IndexReason | null;
    } = {},
  ): void {
    const current = this.rawState(id);
    this.db
      .prepare(
        `INSERT OR REPLACE INTO ask_index
         (analysis_id, state, embedding_model, chunks, embedded, reused_from_cache, keyword_only, reason_code, reason_message, fix_command, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        state,
        values.model !== undefined ? values.model : (current?.embedding_model ?? null),
        values.chunks ?? current?.chunks ?? 0,
        values.embedded ?? current?.embedded ?? 0,
        values.reused ?? current?.reused_from_cache ?? 0,
        values.keywordOnly ?? current?.keyword_only ?? 0,
        values.reason?.code ?? null,
        values.reason?.message ?? null,
        values.reason?.fixCommand ?? null,
        this.now().toISOString(),
      );
  }

  private rawState(id: string): IndexRow | undefined {
    return this.db.prepare('SELECT * FROM ask_index WHERE analysis_id = ?').get(id) as
      IndexRow | undefined;
  }

  status(id: string): AskIndexStatus {
    const row = this.rawState(id);
    if (!row) {
      return {
        analysisId: id,
        state: 'pending',
        chunks: 0,
        embedded: 0,
        keywordOnly: 0,
        reusedFromCache: 0,
        embeddingModel: null,
        reason: null,
        updatedAt: null,
      };
    }
    return {
      analysisId: id,
      state: row.state,
      chunks: row.chunks,
      embedded: row.embedded,
      keywordOnly: row.keyword_only,
      reusedFromCache: row.reused_from_cache,
      embeddingModel: row.embedding_model,
      reason: row.reason_code
        ? {
            code: row.reason_code,
            message: row.reason_message ?? '',
            fixCommand: row.fix_command,
          }
        : null,
      updatedAt: row.updated_at,
    };
  }

  /**
   * Ready analyses whose index must be (re)built: left pending/indexing by a restart, or marked
   * unavailable because the embedding model was missing and it is present now.
   */
  needsIndexing(modelPresent: boolean): string[] {
    return (
      this.db
        .prepare(
          `SELECT i.analysis_id AS id FROM ask_index i JOIN jobs j ON j.analysis_id = i.analysis_id
           WHERE j.stage = 'ready' AND (i.state IN ('pending', 'indexing')
             OR (? = 1 AND i.state = 'unavailable' AND i.reason_code = 'embedding_model_missing'))
           ORDER BY i.updated_at`,
        )
        .all(modelPresent ? 1 : 0) as { id: string }[]
    ).map((r) => r.id);
  }
}

function toChunkRow(row: {
  id: number;
  path: string;
  start_line: number;
  end_line: number;
  chunk_type: ChunkType;
  symbol: string | null;
  language: string | null;
  content: string;
  content_hash: string;
}): ChunkRow {
  return {
    id: row.id,
    path: row.path,
    startLine: row.start_line,
    endLine: row.end_line,
    chunkType: row.chunk_type,
    symbol: row.symbol,
    language: row.language,
    content: row.content,
    contentHash: row.content_hash,
  };
}

/** `getUserById` -> `get User By Id`, `parse_json_body` -> `parse json body`. */
export function splitIdentifier(identifier: string): string {
  return identifier
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[_.$-]+/g, ' ')
    .trim();
}

/** Chunk text plus the words inside compound identifiers, so BM25 matches "user" in `getUserById`. */
export function searchableText(content: string): string {
  const extra = new Set<string>();
  for (const match of content.matchAll(/[A-Za-z_$][A-Za-z0-9_$]{2,}/g)) {
    const word = match[0];
    if (/[a-z][A-Z]|_/.test(word))
      for (const part of splitIdentifier(word).split(' ')) extra.add(part);
  }
  return extra.size === 0 ? content : `${content}\n${[...extra].join(' ')}`;
}
