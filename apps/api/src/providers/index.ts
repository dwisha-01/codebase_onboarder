import type { ModelStatus } from '@onboarder/shared';
import type { Config } from '../config.js';
import { modelStatus } from '../models/model-files.js';
import { FakeEmbeddingProvider, type EmbeddingProvider } from './embedding.js';
import { TransformersEmbeddingProvider } from './transformers-embedding.js';

/** Builds the configured embedding provider. Adding Ollama or a hosted API means one more case here. */
export function createEmbeddingProvider(config: Config): EmbeddingProvider {
  const model = config.models.embedding;
  switch (model.provider) {
    case 'fake':
      return new FakeEmbeddingProvider(model.dimensions);
    case 'transformers':
      return new TransformersEmbeddingProvider({
        modelId: model.modelId,
        dtype: model.dtype,
        dimensions: model.dimensions,
        cacheDir: config.paths.modelCacheDir,
      });
  }
}

/** Current on-disk status of a configured model (re-checked each call: models can be downloaded later). */
export function currentModelStatus(config: Config, role: 'embedding' | 'generation'): ModelStatus {
  return modelStatus(role, config.models[role], config.paths.modelCacheDir, config.platform);
}
