import fs from 'node:fs';
import type { ModelRole, ModelStatus } from '@onboarder/shared';
import type { ModelConfig } from '../config.js';
import { pathFor, type PathPlatform } from '../lib/paths.js';

export const MODELS_DOWNLOAD_COMMAND = 'pnpm models:download';

/** The fix command shown to users; containers override it (MODELS_DOWNLOAD_COMMAND env). */
export function modelsDownloadCommand(env: NodeJS.ProcessEnv = process.env): string {
  return env.MODELS_DOWNLOAD_COMMAND?.trim() || MODELS_DOWNLOAD_COMMAND;
}

/** ONNX file suffix that @huggingface/transformers uses for each dtype. */
const DTYPE_SUFFIX: Record<string, string> = {
  fp32: '',
  fp16: '_fp16',
  q8: '_quantized',
  int8: '_int8',
  uint8: '_uint8',
  q4: '_q4',
  q4f16: '_q4f16',
  bnb4: '_bnb4',
};

/** Files (relative, forward-slash, as in the Hugging Face repo) a model needs at runtime. */
export function requiredModelFiles(role: ModelRole, dtype: string): string[] {
  const suffix = DTYPE_SUFFIX[dtype];
  if (suffix === undefined) {
    throw new Error(
      `Unsupported model dtype "${dtype}". Use one of: ${Object.keys(DTYPE_SUFFIX).join(', ')}.`,
    );
  }
  const common = ['config.json', 'tokenizer.json', 'tokenizer_config.json'];
  return role === 'generation'
    ? [...common, 'generation_config.json', `onnx/model${suffix}.onnx`]
    : [...common, `onnx/model${suffix}.onnx`];
}

/** Absolute location of a cached model file, using the platform's separators. */
export function cachedModelFilePath(
  cacheDir: string,
  modelId: string,
  relativeFile: string,
  platform: PathPlatform,
): string {
  const p = pathFor(platform);
  return p.join(cacheDir, ...modelId.split('/'), ...relativeFile.split('/'));
}

export function modelStatus(
  role: ModelRole,
  model: ModelConfig,
  cacheDir: string,
  platform: PathPlatform,
  exists: (file: string) => boolean = fs.existsSync,
): ModelStatus {
  if (model.provider === 'fake') {
    return {
      role,
      provider: model.provider,
      modelId: model.modelId,
      dtype: model.dtype,
      present: true,
      missingFiles: [],
      fixCommand: null,
    };
  }
  const missingFiles = requiredModelFiles(role, model.dtype).filter(
    (file) => !exists(cachedModelFilePath(cacheDir, model.modelId, file, platform)),
  );
  return {
    role,
    provider: model.provider,
    modelId: model.modelId,
    dtype: model.dtype,
    present: missingFiles.length === 0,
    missingFiles,
    fixCommand: missingFiles.length === 0 ? null : modelsDownloadCommand(),
  };
}
