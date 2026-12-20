import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  cachedModelFilePath,
  MODELS_DOWNLOAD_COMMAND,
  modelStatus,
  requiredModelFiles,
} from '../src/models/model-files.js';

const tempDirs: string[] = [];
afterEach(() =>
  tempDirs.splice(0).forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })),
);

const embedding = {
  provider: 'transformers' as const,
  modelId: 'jinaai/jina-embeddings-v2-base-code',
  dtype: 'q8',
};
const generation = {
  provider: 'transformers' as const,
  modelId: 'onnx-community/Qwen2.5-Coder-0.5B-Instruct',
  dtype: 'q4',
};

describe('requiredModelFiles', () => {
  it('maps dtypes to the ONNX file names the library loads', () => {
    expect(requiredModelFiles('embedding', 'q8')).toContain('onnx/model_quantized.onnx');
    expect(requiredModelFiles('generation', 'q4')).toEqual(
      expect.arrayContaining(['onnx/model_q4.onnx', 'generation_config.json', 'tokenizer.json']),
    );
  });

  it('rejects unknown dtypes', () => {
    expect(() => requiredModelFiles('embedding', 'q3')).toThrow(/Unsupported model dtype/);
  });
});

describe('cachedModelFilePath', () => {
  it('uses backslashes for Windows caches', () => {
    expect(
      cachedModelFilePath(
        'C:\\data\\models',
        embedding.modelId,
        'onnx/model_quantized.onnx',
        'win32',
      ),
    ).toBe('C:\\data\\models\\jinaai\\jina-embeddings-v2-base-code\\onnx\\model_quantized.onnx');
  });

  it('uses forward slashes for POSIX caches', () => {
    expect(cachedModelFilePath('/data/models', embedding.modelId, 'config.json', 'posix')).toBe(
      '/data/models/jinaai/jina-embeddings-v2-base-code/config.json',
    );
  });
});

describe('modelStatus', () => {
  it('lists missing files and the exact fix command', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'models-'));
    tempDirs.push(dir);
    const status = modelStatus(
      'generation',
      generation,
      dir,
      process.platform === 'win32' ? 'win32' : 'posix',
    );
    expect(status.present).toBe(false);
    expect(status.missingFiles).toContain('onnx/model_q4.onnx');
    expect(status.fixCommand).toBe(MODELS_DOWNLOAD_COMMAND);
  });

  it('reports present when every file exists', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'models-'));
    tempDirs.push(dir);
    const platform = process.platform === 'win32' ? 'win32' : 'posix';
    for (const file of requiredModelFiles('embedding', 'q8')) {
      const full = cachedModelFilePath(dir, embedding.modelId, file, platform);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, '');
    }
    expect(modelStatus('embedding', embedding, dir, platform)).toMatchObject({
      present: true,
      missingFiles: [],
      fixCommand: null,
    });
  });

  it('checks Windows-style paths without touching the disk', () => {
    const seen: string[] = [];
    modelStatus('embedding', embedding, 'C:\\cache', 'win32', (file) => {
      seen.push(file);
      return true;
    });
    expect(
      seen.every((file) => file.startsWith('C:\\cache\\jinaai\\') && !file.includes('/')),
    ).toBe(true);
  });

  it('treats fake providers as always present', () => {
    expect(
      modelStatus('embedding', { ...embedding, provider: 'fake' }, '/nowhere', 'posix').present,
    ).toBe(true);
  });
});
