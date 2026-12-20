import { describe, expect, it } from 'vitest';
import {
  cosineSimilarity,
  FakeEmbeddingProvider,
  l2Normalize,
} from '../src/providers/embedding.js';

describe('vector helpers', () => {
  it('normalizes to unit length and leaves zero vectors alone', () => {
    const v = l2Normalize(new Float32Array([3, 4]));
    expect(Array.from(v)).toEqual([expect.closeTo(0.6), expect.closeTo(0.8)]);
    expect(Array.from(l2Normalize(new Float32Array([0, 0])))).toEqual([0, 0]);
  });

  it('computes cosine similarity and rejects mismatched lengths', () => {
    expect(cosineSimilarity(new Float32Array([1, 0]), new Float32Array([1, 0]))).toBeCloseTo(1);
    expect(cosineSimilarity(new Float32Array([1, 0]), new Float32Array([0, 1]))).toBeCloseTo(0);
    expect(() => cosineSimilarity(new Float32Array(2), new Float32Array(3))).toThrow(/mismatch/);
  });
});

describe('FakeEmbeddingProvider', () => {
  it('is deterministic, normalized and sized by configuration', async () => {
    const provider = new FakeEmbeddingProvider(64);
    const [a, b] = await provider.embed(['function getUser()', 'function getUser()']);
    expect(a).toHaveLength(64);
    expect(Array.from(a!)).toEqual(Array.from(b!));
    expect(Math.hypot(...a!)).toBeCloseTo(1);
    expect(provider.id).toBe('fake:trigram:64');
  });

  it('ranks text sharing code tokens above unrelated text', async () => {
    const provider = new FakeEmbeddingProvider();
    const [query, related, unrelated] = await provider.embed([
      'fetch user profile',
      'async function fetchUserProfile(id) { return fetch(`/users/${id}`) }',
      'SELECT count(*) FROM orders GROUP BY region',
    ]);
    expect(cosineSimilarity(query!, related!)).toBeGreaterThan(
      cosineSimilarity(query!, unrelated!),
    );
  });

  it('honours an aborted signal', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      new FakeEmbeddingProvider().embed(['x'], { signal: controller.signal }),
    ).rejects.toThrow();
  });
});
