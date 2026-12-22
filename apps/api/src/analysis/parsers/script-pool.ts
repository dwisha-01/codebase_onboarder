import { Worker } from 'node:worker_threads';
import type { ParsedFile } from '../types.js';
import { parseScriptBatch } from './index.js';
import type { ScriptWorkerRequest, ScriptWorkerResponse } from './script-worker.js';
import type { SourceInput } from './typescript.js';

/** Parses TypeScript/JavaScript batches; `close` must be called when the analysis is done. */
export interface ScriptParser {
  parse(inputs: SourceInput[]): Promise<Map<string, ParsedFile>>;
  close(): Promise<void>;
}

/** Parses on the calling thread (small repositories, tests, or ANALYZE_WORKERS=1). */
export function inlineScriptParser(): ScriptParser {
  return {
    parse: async (inputs) => parseScriptBatch(inputs),
    close: async () => {},
  };
}

/**
 * A bounded pool of worker threads, each parsing one batch at a time. Batches are independent
 * (each gets its own compiler program), so results are identical to parsing them in order on one
 * thread; only wall time changes. Workers start lazily and are terminated by `close`.
 */
export function workerScriptParser(size: number): ScriptParser {
  const ext = import.meta.url.endsWith('.ts') ? 'ts' : 'js';
  const workerUrl = new URL(`./script-worker.${ext}`, import.meta.url);
  const execArgv = ext === 'ts' ? ['--import', import.meta.resolve('tsx')] : [];

  interface Task {
    request: ScriptWorkerRequest;
    resolve: (results: Map<string, ParsedFile>) => void;
    reject: (error: Error) => void;
  }
  const idle: Worker[] = [];
  const all: Worker[] = [];
  const queue: Task[] = [];
  const running = new Map<Worker, Task>();
  let nextId = 0;
  let closed = false;

  const startWorker = (): Worker => {
    const worker = new Worker(workerUrl, { execArgv });
    worker.on('message', (response: ScriptWorkerResponse) => {
      const task = running.get(worker);
      running.delete(worker);
      if (task) {
        if (response.ok) task.resolve(new Map(response.results));
        else task.reject(new Error(response.error));
      }
      idle.push(worker);
      pump();
    });
    const crash = (error: Error) => {
      const task = running.get(worker);
      running.delete(worker);
      all.splice(all.indexOf(worker), 1);
      const at = idle.indexOf(worker);
      if (at !== -1) idle.splice(at, 1);
      task?.reject(error);
      pump();
    };
    worker.on('error', crash);
    worker.on('exit', (code) => {
      if (!closed) crash(new Error(`The parser worker exited (code ${code}).`));
    });
    all.push(worker);
    return worker;
  };

  const pump = () => {
    while (queue.length > 0 && !closed) {
      const worker = idle.pop() ?? (all.length < size ? startWorker() : null);
      if (!worker) return;
      const task = queue.shift()!;
      running.set(worker, task);
      worker.postMessage(task.request);
    }
  };

  return {
    parse(inputs) {
      if (closed) return Promise.reject(new Error('The parser pool is closed.'));
      return new Promise((resolve, reject) => {
        queue.push({ request: { id: nextId++, inputs }, resolve, reject });
        pump();
      });
    },
    async close() {
      closed = true;
      for (const task of queue.splice(0)) task.reject(new Error('The parser pool was closed.'));
      for (const task of running.values()) task.reject(new Error('The parser pool was closed.'));
      running.clear();
      await Promise.all(all.splice(0).map((worker) => worker.terminate()));
    },
  };
}
