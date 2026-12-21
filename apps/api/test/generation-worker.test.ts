import { afterEach, describe, expect, it } from 'vitest';
import {
  GenerationBusyError,
  GenerationCancelledError,
  GenerationTimeoutError,
  type ChatMessage,
} from '../src/providers/generation.js';
import { WorkerGenerationProvider } from '../src/providers/worker-generation.js';

const providers: WorkerGenerationProvider[] = [];
afterEach(async () => {
  await Promise.all(providers.splice(0).map((p) => p.dispose()));
});

function provider(workerData: Record<string, unknown> = {}, maxWaiting = 2) {
  const p = new WorkerGenerationProvider({
    id: 'test:worker',
    workerUrl: new URL('./fixtures/fake-generation-worker.mjs', import.meta.url),
    workerData: { greeting: 'Hello', ...workerData },
    maxWaiting,
  });
  providers.push(p);
  return p;
}

const ask = (content: string): ChatMessage[] => [{ role: 'user', content }];

describe('WorkerGenerationProvider (generation in a worker thread)', () => {
  it('streams tokens and returns the full text', async () => {
    const p = provider();
    const tokens: string[] = [];
    const result = await p.generate(ask('hi'), {
      maxNewTokens: 10,
      timeoutMs: 5000,
      onToken: (t) => tokens.push(t),
    });
    expect(tokens).toEqual(['Hello ', 'world']);
    expect(result).toEqual({ text: 'Hello world', finishReason: 'stop' });
    expect(await p.countTokens(['abc', 'hello'])).toEqual([3, 5]);
    expect(p.alive).toBe(true);
  });

  it('kills a generation that passes the time limit, then works again with a fresh worker', async () => {
    const p = provider();
    await expect(
      p.generate(ask('HANG'), { maxNewTokens: 10, timeoutMs: 150 }),
    ).rejects.toBeInstanceOf(GenerationTimeoutError);
    expect(p.alive).toBe(false); // the stuck worker was terminated, not left running
    const result = await p.generate(ask('again'), { maxNewTokens: 10, timeoutMs: 5000 });
    expect(result.text).toBe('Hello world');
  });

  it('cancels on abort and terminates the worker', async () => {
    const p = provider();
    const controller = new AbortController();
    const pending = p.generate(ask('HANG'), {
      maxNewTokens: 10,
      timeoutMs: 10_000,
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 50);
    await expect(pending).rejects.toBeInstanceOf(GenerationCancelledError);
    expect(p.alive).toBe(false);
  });

  it('reports worker errors and crashes', async () => {
    const p = provider();
    await expect(p.generate(ask('FAIL'), { maxNewTokens: 10, timeoutMs: 5000 })).rejects.toThrow(
      'model exploded',
    );
    await expect(p.generate(ask('CRASH'), { maxNewTokens: 10, timeoutMs: 5000 })).rejects.toThrow(
      /exited/,
    );
    expect((await p.generate(ask('ok'), { maxNewTokens: 10, timeoutMs: 5000 })).text).toBe(
      'Hello world',
    );
  });

  it('runs one request at a time and refuses when too many are waiting', async () => {
    const p = provider({ delayMs: 100 }, 1);
    const order: string[] = [];
    const run = (name: string) =>
      p.generate(ask(name), { maxNewTokens: 10, timeoutMs: 5000 }).then(() => order.push(name));
    const first = run('a');
    const second = run('b');
    await expect(run('c')).rejects.toBeInstanceOf(GenerationBusyError);
    await Promise.all([first, second]);
    expect(order).toEqual(['a', 'b']);
  });
});
