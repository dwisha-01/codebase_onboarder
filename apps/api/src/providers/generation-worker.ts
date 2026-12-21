/**
 * Worker thread that owns the local generation model (@huggingface/transformers, ONNX on CPU).
 * The main thread terminates this worker to stop a generation that is too slow or cancelled.
 * It never downloads: models come from `pnpm models:download`.
 */
import { parentPort, workerData } from 'node:worker_threads';
import type { WorkerRequest, WorkerResponse } from './worker-generation.js';

interface WorkerConfig {
  modelId: string;
  dtype: string;
  cacheDir: string;
}

interface Tokenizer {
  encode(text: string): number[];
}
type Generator = ((
  input: { role: string; content: string }[],
  options: Record<string, unknown>,
) => Promise<{ generated_text: string | { role: string; content: string }[] }[]>) & {
  tokenizer: Tokenizer;
};

const config = workerData as WorkerConfig;
let generator: Promise<Generator> | null = null;

function post(message: WorkerResponse): void {
  parentPort!.postMessage(message);
}

async function load(): Promise<Generator> {
  const { env, pipeline } = await import('@huggingface/transformers');
  env.cacheDir = config.cacheDir;
  env.localModelPath = config.cacheDir;
  env.allowLocalModels = true;
  env.allowRemoteModels = false;
  const loaded = await pipeline('text-generation', config.modelId, {
    dtype: config.dtype as 'q4',
    device: 'cpu',
  });
  return loaded as unknown as Generator;
}

async function handle(message: WorkerRequest): Promise<void> {
  if (!generator) {
    const loading = load();
    generator = loading;
    // A failed load (e.g. model files missing) is retried on the next request.
    loading.catch(() => {
      if (generator === loading) generator = null;
    });
  }
  const model = await generator;
  if (message.type === 'count') {
    post({
      type: 'counts',
      id: message.id,
      counts: message.texts.map((text) => model.tokenizer.encode(text).length),
    });
    return;
  }
  const { TextStreamer } = await import('@huggingface/transformers');
  const streamer = new TextStreamer(model.tokenizer as never, {
    skip_prompt: true,
    skip_special_tokens: true,
    callback_function: (text: string) => post({ type: 'token', id: message.id, text }),
  });
  const output = await model(message.messages, {
    max_new_tokens: message.maxNewTokens,
    do_sample: false, // greedy decoding: the same evidence gives the same answer
    streamer,
  });
  const generated = output[0]?.generated_text;
  const text = Array.isArray(generated) ? (generated.at(-1)?.content ?? '') : (generated ?? '');
  const length = model.tokenizer.encode(text).length;
  post({
    type: 'done',
    id: message.id,
    text: text.trim(),
    finishReason: length >= message.maxNewTokens ? 'length' : 'stop',
  });
}

parentPort!.on('message', (message: WorkerRequest) => {
  handle(message).catch((error: unknown) => {
    post({
      type: 'error',
      id: message.id,
      message: error instanceof Error ? error.message : String(error),
    });
  });
});
