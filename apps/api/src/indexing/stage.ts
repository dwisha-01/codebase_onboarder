import type { FileKind, ModelStatus } from '@onboarder/shared';
import type { Db } from '../db/database.js';
import type { EmbeddingProvider } from '../providers/embedding.js';
import { chunkFile, isChunkable, type Chunk, type ChunkSymbol } from './chunker.js';
import { isKeywordOnly } from './embed-policy.js';
import { embeddingText, IndexStore } from './index-store.js';

export interface ChunkingFile {
  path: string;
  language: string | null;
  kind: FileKind;
  textRetained: boolean;
}

export interface ChunkingOptions {
  files: ChunkingFile[];
  readText: (path: string) => Promise<string>;
  maxChunks: number;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}

/** Splits every retained, chunkable file into chunks and stores them with a keyword index. */
export async function runChunkingStage(
  id: string,
  db: Db,
  options: ChunkingOptions,
): Promise<{ chunks: number; files: number; truncated: boolean }> {
  const symbolsByPath = new Map<string, ChunkSymbol[]>();
  const symbolRows = db
    .prepare(
      'SELECT path, name, kind, start_line, end_line, parent FROM symbols WHERE analysis_id = ?',
    )
    .all(id) as {
    path: string;
    name: string;
    kind: string;
    start_line: number;
    end_line: number;
    parent: string | null;
  }[];
  for (const row of symbolRows) {
    const list = symbolsByPath.get(row.path) ?? [];
    list.push({
      name: row.name,
      kind: row.kind,
      startLine: row.start_line,
      endLine: row.end_line,
      parent: row.parent,
    });
    symbolsByPath.set(row.path, list);
  }

  // Application code first, so the chunk cap drops vendored samples rather than core files.
  const files = options.files
    .filter((f) => f.textRetained && isChunkable(f.path, f.kind))
    .sort((a, b) => rank(a) - rank(b) || a.path.localeCompare(b.path));

  const chunks: Chunk[] = [];
  let truncated = false;
  let chunkedFiles = 0;
  for (const [index, file] of files.entries()) {
    options.signal?.throwIfAborted();
    const text = await options.readText(file.path);
    const fileChunks = chunkFile({
      path: file.path,
      language: file.language,
      kind: file.kind,
      text,
      symbols: symbolsByPath.get(file.path) ?? [],
    });
    if (chunks.length + fileChunks.length > options.maxChunks) {
      truncated = true;
      break;
    }
    chunks.push(...fileChunks);
    if (fileChunks.length > 0) chunkedFiles++;
    options.onProgress?.(index + 1, files.length);
  }
  new IndexStore(db).saveChunks(id, chunks);
  return { chunks: chunks.length, files: chunkedFiles, truncated };
}

function rank(file: ChunkingFile): number {
  if (file.kind === 'source')
    return /(^|\/)(tests?|__tests__|spec|examples?)\//i.test(file.path) ? 1 : 0;
  if (file.kind === 'documentation') return 2;
  return 3;
}

export interface EmbeddingOptions {
  provider: EmbeddingProvider;
  /** Status of the configured embedding model files; a missing model leaves Ask unavailable. */
  modelStatus: ModelStatus;
  batchSize: number;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}

export type EmbeddingResult =
  | { state: 'ready'; embedded: number; reused: number }
  | { state: 'unavailable'; code: string; message: string };

/**
 * Embeds every chunk whose text has no cached vector for this model yet. Vectors are cached by
 * (model id, sha256 of the embedded text), so re-analyzing the same code reuses them.
 * A missing or broken model does not fail the analysis: the dashboard stays usable and the
 * Ask index is marked unavailable with the fix. Cancellation still propagates.
 */
export async function runEmbeddingStage(
  id: string,
  db: Db,
  options: EmbeddingOptions,
): Promise<EmbeddingResult> {
  const store = new IndexStore(db);
  const { provider, modelStatus } = options;

  if (!modelStatus.present) {
    const message = `The embedding model ${modelStatus.modelId} (${modelStatus.dtype}) is not downloaded, so Ask is unavailable for this analysis. Run "${modelStatus.fixCommand}"; the index is built automatically the next time the API starts.`;
    store.setState(id, 'unavailable', {
      model: provider.id,
      reason: { code: 'embedding_model_missing', message, fixCommand: modelStatus.fixCommand },
    });
    return { state: 'unavailable', code: 'embedding_model_missing', message };
  }

  // Test code and tiny files are keyword-only (see embed-policy.ts).
  const kinds = new Map(
    (
      db.prepare('SELECT path, kind FROM files WHERE analysis_id = ?').all(id) as {
        path: string;
        kind: string;
      }[]
    ).map((f) => [f.path, f.kind]),
  );
  const chunks = store.chunks(id);
  const perFile = new Map<string, number>();
  for (const c of chunks) perFile.set(c.path, (perFile.get(c.path) ?? 0) + 1);
  const toEmbed = chunks.filter(
    (c) => !isKeywordOnly(c, kinds.get(c.path) ?? 'source', perFile.get(c.path)!),
  );
  const keywordOnly = chunks.length - toEmbed.length;
  const wanted = new Set(toEmbed.map((c) => c.contentHash));
  const total = wanted.size;
  const missing = new Set(store.missingHashes(id, provider.id).filter((h) => wanted.has(h)));
  const reused = total - missing.size;
  store.setState(id, 'indexing', { model: provider.id, embedded: reused, reused, keywordOnly });

  // One representative text per missing hash.
  const pending: { hash: string; text: string }[] = [];
  for (const chunk of toEmbed) {
    if (!missing.has(chunk.contentHash)) continue;
    missing.delete(chunk.contentHash);
    pending.push({ hash: chunk.contentHash, text: embeddingText(chunk) });
  }

  let embedded = reused;
  try {
    for (let i = 0; i < pending.length; i += options.batchSize) {
      options.signal?.throwIfAborted();
      const batch = pending.slice(i, i + options.batchSize);
      const vectors = await provider.embed(
        batch.map((b) => b.text),
        { signal: options.signal },
      );
      if (vectors.length !== batch.length) {
        throw new Error(
          `Embedding provider returned ${vectors.length} vectors for ${batch.length} texts.`,
        );
      }
      store.saveVectors(
        provider.id,
        batch.map((b, j) => ({ hash: b.hash, vector: vectors[j]! })),
      );
      embedded += batch.length;
      store.setState(id, 'indexing', { embedded });
      options.onProgress?.(embedded, total);
    }
  } catch (error) {
    if (options.signal?.aborted) throw error;
    const detail = error instanceof Error ? error.message : String(error);
    const message = `Computing embeddings failed, so Ask is unavailable for this analysis: ${detail}`;
    store.setState(id, 'unavailable', {
      embedded,
      reason: { code: 'embedding_failed', message, fixCommand: null },
    });
    return { state: 'unavailable', code: 'embedding_failed', message };
  }

  store.setState(id, 'ready', { embedded, reused, reason: null });
  return { state: 'ready', embedded: embedded - reused, reused };
}
