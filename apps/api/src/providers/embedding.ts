import { createHash } from 'node:crypto';

export interface EmbedOptions {
  signal?: AbortSignal;
}

/**
 * Turns text into fixed-size, L2-normalized vectors. Implementations: local ONNX via
 * @huggingface/transformers, a deterministic fake for tests; Ollama or a hosted API can be added
 * behind the same interface.
 */
export interface EmbeddingProvider {
  /** Stable identifier, included in embedding cache keys (e.g. "transformers:jinaai/...:q8"). */
  readonly id: string;
  readonly dimensions: number;
  embed(texts: string[], options?: EmbedOptions): Promise<Float32Array[]>;
}

export function l2Normalize(vector: Float32Array): Float32Array {
  let sum = 0;
  for (const value of vector) sum += value * value;
  const norm = Math.sqrt(sum);
  if (norm === 0) return vector;
  return vector.map((value) => value / norm);
}

export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) throw new Error(`Vector length mismatch: ${a.length} vs ${b.length}`);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!;
    const y = b[i]!;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  return normA === 0 || normB === 0 ? 0 : dot / Math.sqrt(normA * normB);
}

/**
 * Deterministic test double: hashes character trigrams into buckets, so texts that share code
 * tokens score higher than unrelated ones. No model files needed.
 */
export class FakeEmbeddingProvider implements EmbeddingProvider {
  readonly id: string;

  constructor(readonly dimensions = 768) {
    this.id = `fake:trigram:${dimensions}`;
  }

  async embed(texts: string[], options: EmbedOptions = {}): Promise<Float32Array[]> {
    return texts.map((text) => {
      options.signal?.throwIfAborted();
      const vector = new Float32Array(this.dimensions);
      const normalized = text.toLowerCase();
      for (let i = 0; i + 3 <= normalized.length; i++) {
        const digest = createHash('sha1')
          .update(normalized.slice(i, i + 3))
          .digest();
        const bucket = digest.readUInt32LE(0) % this.dimensions;
        vector[bucket] = (vector[bucket] ?? 0) + 1;
      }
      return l2Normalize(vector);
    });
  }
}
