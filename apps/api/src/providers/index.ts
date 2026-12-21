import type { ModelStatus } from '@onboarder/shared';
import type { Config } from '../config.js';
import { modelStatus } from '../models/model-files.js';
import { FakeEmbeddingProvider, type EmbeddingProvider } from './embedding.js';
import { FakeGenerationProvider, type GenerationProvider } from './generation.js';
import { TransformersEmbeddingProvider } from './transformers-embedding.js';
import { WorkerGenerationProvider } from './worker-generation.js';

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

/** Builds the configured generation provider (local ONNX runs in a worker thread). */
export function createGenerationProvider(config: Config): GenerationProvider {
  const model = config.models.generation;
  switch (model.provider) {
    case 'fake':
      return new FakeGenerationProvider();
    case 'transformers': {
      const ext = import.meta.url.endsWith('.ts') ? 'ts' : 'js';
      return new WorkerGenerationProvider({
        id: `transformers:${model.modelId}:${model.dtype}`,
        workerUrl: new URL(`./generation-worker.${ext}`, import.meta.url),
        workerData: {
          modelId: model.modelId,
          dtype: model.dtype,
          cacheDir: config.paths.modelCacheDir,
        },
      });
    }
  }
}

/** Current on-disk status of a configured model (re-checked each call: models can be downloaded later). */
export function currentModelStatus(config: Config, role: 'embedding' | 'generation'): ModelStatus {
  return modelStatus(role, config.models[role], config.paths.modelCacheDir, config.platform);
}
