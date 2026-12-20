import type { EmbedOptions, EmbeddingProvider } from './embedding.js';

export interface TransformersEmbeddingOptions {
  modelId: string;
  dtype: string;
  dimensions: number;
  cacheDir: string;
  /** Only the download script sets this; the server never fetches models at runtime. */
  allowRemote?: boolean;
  onProgress?: (event: { status: string; file?: string; progress?: number }) => void;
}

type Extractor = (
  texts: string[],
  options: { pooling: 'mean'; normalize: boolean },
) => Promise<{ dims: number[]; data: Float32Array }>;

/** Local ONNX embeddings on CPU via @huggingface/transformers. The library is loaded lazily. */
export class TransformersEmbeddingProvider implements EmbeddingProvider {
  readonly id: string;
  readonly dimensions: number;
  private extractor: Promise<Extractor> | null = null;

  constructor(private readonly options: TransformersEmbeddingOptions) {
    this.id = `transformers:${options.modelId}:${options.dtype}`;
    this.dimensions = options.dimensions;
  }

  /** Loads the model (downloading only when allowRemote is true). Safe to call repeatedly. */
  load(): Promise<Extractor> {
    this.extractor ??= (async () => {
      const { env, pipeline } = await import('@huggingface/transformers');
      env.cacheDir = this.options.cacheDir;
      env.localModelPath = this.options.cacheDir;
      env.allowLocalModels = true;
      env.allowRemoteModels = this.options.allowRemote ?? false;
      const extractor = await pipeline('feature-extraction', this.options.modelId, {
        // Keys are validated by the library at runtime; the union type is narrower than our config string.
        dtype: this.options.dtype as 'q8',
        device: 'cpu',
        progress_callback: this.options.onProgress as never,
      });
      return extractor as unknown as Extractor;
    })();
    this.extractor.catch(() => {
      this.extractor = null;
    });
    return this.extractor;
  }

  async embed(texts: string[], options: EmbedOptions = {}): Promise<Float32Array[]> {
    if (texts.length === 0) return [];
    const extractor = await this.load();
    options.signal?.throwIfAborted();
    const output = await extractor(texts, { pooling: 'mean', normalize: true });
    const width = output.dims[output.dims.length - 1] ?? 0;
    if (width !== this.dimensions) {
      throw new Error(
        `Embedding model ${this.options.modelId} produced ${width}-dimensional vectors, but EMBEDDING_DIMENSIONS is ${this.dimensions}.`,
      );
    }
    return texts.map((_, row) => output.data.slice(row * width, (row + 1) * width));
  }
}
