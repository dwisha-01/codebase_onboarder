import { tsxImportArgv } from '../lib/tsx-loader.js';
import { Worker } from 'node:worker_threads';
import {
  GenerationBusyError,
  GenerationCancelledError,
  GenerationTimeoutError,
  type ChatMessage,
  type GenerateOptions,
  type GenerationProvider,
  type GenerationResult,
} from './generation.js';

/** Messages exchanged with the worker (see generation-worker.ts). */
export type WorkerRequest =
  | { type: 'count'; id: number; texts: string[] }
  | { type: 'generate'; id: number; messages: ChatMessage[]; maxNewTokens: number };

export type WorkerResponse =
  | { type: 'counts'; id: number; counts: number[] }
  | { type: 'token'; id: number; text: string }
  | { type: 'done'; id: number; text: string; finishReason: 'stop' | 'length' }
  | { type: 'error'; id: number; message: string };

export interface WorkerGenerationOptions {
  id: string;
  /** Worker module; a `.ts` file is run through the tsx loader. */
  workerUrl: URL;
  workerData: unknown;
  /** Requests allowed to wait while one runs; more are refused as busy. */
  maxWaiting?: number;
  /** Time allowed for loading the model and counting tokens. */
  countTimeoutMs?: number;
}

/**
 * Runs generation in a worker thread. A worker thread can be terminated at any point, so a stuck
 * or slow generation is really stopped (an in-process ONNX call cannot be interrupted). The model
 * stays loaded between questions; after a kill the next request starts a fresh worker.
 * Requests run one at a time: a 0.5B model on CPU gains nothing from parallel runs.
 */
export class WorkerGenerationProvider implements GenerationProvider {
  readonly id: string;
  private worker: Worker | null = null;
  private nextId = 1;
  private queue: Promise<unknown> = Promise.resolve();
  private waiting = 0;
  private readonly handlers = new Map<number, (message: WorkerResponse) => void>();
  private readonly crashHandlers = new Set<(error: Error) => void>();

  constructor(private readonly options: WorkerGenerationOptions) {
    this.id = options.id;
  }

  /** True while a worker (and so a loaded model) exists. */
  get alive(): boolean {
    return this.worker !== null;
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const isTs = this.options.workerUrl.pathname.endsWith('.ts');
    const worker = new Worker(this.options.workerUrl, {
      workerData: this.options.workerData,
      execArgv: isTs ? tsxImportArgv() : [],
    });
    worker.on('message', (message: WorkerResponse) => this.handlers.get(message.id)?.(message));
    const crash = (error: Error) => {
      if (this.worker === worker) this.worker = null;
      for (const handler of [...this.crashHandlers]) handler(error);
    };
    worker.on('error', crash);
    worker.on('exit', (code) => {
      if (this.worker === worker) crash(new Error(`The generation worker exited (code ${code}).`));
    });
    worker.unref();
    this.worker = worker;
    return worker;
  }

  private kill(): void {
    const worker = this.worker;
    this.worker = null;
    if (worker) void worker.terminate();
  }

  /** Serializes requests; refuses when too many are already waiting. */
  private exclusive<T>(task: () => Promise<T>): Promise<T> {
    if (this.waiting > (this.options.maxWaiting ?? 2)) {
      return Promise.reject(new GenerationBusyError());
    }
    this.waiting++;
    const run = this.queue.then(task, task);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run.finally(() => {
      this.waiting--;
    });
  }

  private request<T>(
    message: WorkerRequest,
    timeoutMs: number,
    signal: AbortSignal | undefined,
    onMessage: (
      response: WorkerResponse,
      resolve: (value: T) => void,
      reject: (error: Error) => void,
    ) => void,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (signal?.aborted) {
        reject(new GenerationCancelledError());
        return;
      }
      const worker = this.ensureWorker();
      let settled = false;
      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        this.handlers.delete(message.id);
        this.crashHandlers.delete(onCrash);
        fn();
      };
      const timer = setTimeout(() => {
        this.kill();
        finish(() => reject(new GenerationTimeoutError(timeoutMs)));
      }, timeoutMs);
      const onAbort = () => {
        this.kill();
        finish(() => reject(new GenerationCancelledError()));
      };
      const onCrash = (error: Error) => finish(() => reject(error));
      signal?.addEventListener('abort', onAbort, { once: true });
      this.crashHandlers.add(onCrash);
      this.handlers.set(message.id, (response) => {
        if (response.type === 'error') {
          finish(() => reject(new Error(response.message)));
          return;
        }
        onMessage(
          response,
          (value) => finish(() => resolve(value)),
          (error) => finish(() => reject(error)),
        );
      });
      worker.postMessage(message);
    });
  }

  countTokens(texts: string[], signal?: AbortSignal): Promise<number[]> {
    return this.exclusive(() =>
      this.request<number[]>(
        { type: 'count', id: this.nextId++, texts },
        this.options.countTimeoutMs ?? 120_000,
        signal,
        (response, resolve) => {
          if (response.type === 'counts') resolve(response.counts);
        },
      ),
    );
  }

  generate(messages: ChatMessage[], options: GenerateOptions): Promise<GenerationResult> {
    return this.exclusive(() =>
      this.request<GenerationResult>(
        { type: 'generate', id: this.nextId++, messages, maxNewTokens: options.maxNewTokens },
        options.timeoutMs,
        options.signal,
        (response, resolve) => {
          if (response.type === 'token') options.onToken?.(response.text);
          else if (response.type === 'done')
            resolve({ text: response.text, finishReason: response.finishReason });
        },
      ),
    );
  }

  async dispose(): Promise<void> {
    const worker = this.worker;
    this.worker = null;
    await worker?.terminate();
  }
}
