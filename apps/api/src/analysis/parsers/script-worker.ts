/**
 * Worker thread that parses batches of TypeScript/JavaScript files with the compiler API.
 * It only reads the text it is sent; it never executes repository code.
 */
import { parentPort } from 'node:worker_threads';
import type { ParsedFile } from '../types.js';
import type { SourceInput } from './typescript.js';
import { parseScriptBatch } from './index.js';

export interface ScriptWorkerRequest {
  id: number;
  inputs: SourceInput[];
}
export type ScriptWorkerResponse =
  | { id: number; ok: true; results: [string, ParsedFile][] }
  | { id: number; ok: false; error: string };

parentPort?.on('message', (request: ScriptWorkerRequest) => {
  let response: ScriptWorkerResponse;
  try {
    response = { id: request.id, ok: true, results: [...parseScriptBatch(request.inputs)] };
  } catch (error) {
    response = {
      id: request.id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
  parentPort?.postMessage(response);
});
