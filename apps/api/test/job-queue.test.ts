import { describe, expect, it } from 'vitest';
import { JobQueue } from '../src/analyses/job-queue.js';

const tick = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));

describe('JobQueue', () => {
  it('never runs more than `concurrency` jobs at once and runs all of them in order', async () => {
    let active = 0;
    let peak = 0;
    const started: string[] = [];
    const queue = new JobQueue(2, async (id) => {
      started.push(id);
      active++;
      peak = Math.max(peak, active);
      await tick(10);
      active--;
    });
    for (const id of ['a', 'b', 'c', 'd', 'e']) queue.enqueue(id);
    expect(queue.size).toEqual({ pending: 3, running: 2 });

    await queue.onIdle();
    expect(peak).toBe(2);
    expect(started).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('ignores a job that is already pending or running', async () => {
    const runs: string[] = [];
    const queue = new JobQueue(1, async (id) => {
      runs.push(id);
      await tick();
    });
    queue.enqueue('a');
    queue.enqueue('a');
    queue.enqueue('b');
    queue.enqueue('b');
    await queue.onIdle();
    expect(runs).toEqual(['a', 'b']);
  });

  it('keeps going after a runner throws and reports the error', async () => {
    const errors: string[] = [];
    const runs: string[] = [];
    const queue = new JobQueue(
      1,
      async (id) => {
        runs.push(id);
        if (id === 'bad') throw new Error('boom');
      },
      (id) => errors.push(id),
    );
    queue.enqueue('bad');
    queue.enqueue('good');
    await queue.onIdle();
    expect(runs).toEqual(['bad', 'good']);
    expect(errors).toEqual(['bad']);
  });

  it('aborts running jobs and drops pending ones on shutdown', async () => {
    const aborted: string[] = [];
    const queue = new JobQueue(
      1,
      (id, signal) =>
        new Promise<void>((resolve) => {
          signal.addEventListener('abort', () => {
            aborted.push(id);
            resolve();
          });
        }),
    );
    queue.enqueue('running');
    queue.enqueue('pending');
    await queue.shutdown();
    expect(aborted).toEqual(['running']);
    expect(() => queue.enqueue('late')).toThrow(/shut down/);
  });

  it('rejects an invalid concurrency', () => {
    expect(() => new JobQueue(0, async () => {})).toThrow();
  });
});
