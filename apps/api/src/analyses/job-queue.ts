export type JobRunner = (id: string, signal: AbortSignal) => Promise<void>;

/**
 * In-process FIFO queue that runs at most `concurrency` jobs at once. Job state lives in SQLite;
 * this class only schedules. Runner errors are the runner's job to record — the queue just keeps going.
 */
export class JobQueue {
  private readonly pending: string[] = [];
  private readonly running = new Map<string, AbortController>();
  private idleWaiters: (() => void)[] = [];
  private stopped = false;

  constructor(
    private readonly concurrency: number,
    private readonly runner: JobRunner,
    private readonly onRunnerError: (id: string, error: unknown) => void = () => {},
  ) {
    if (!Number.isInteger(concurrency) || concurrency < 1)
      throw new Error('concurrency must be a positive integer');
  }

  enqueue(id: string): void {
    if (this.stopped) throw new Error('Queue is shut down');
    if (this.running.has(id) || this.pending.includes(id)) return;
    this.pending.push(id);
    this.pump();
  }

  get size(): { pending: number; running: number } {
    return { pending: this.pending.length, running: this.running.size };
  }

  isActive(id: string): boolean {
    return this.running.has(id) || this.pending.includes(id);
  }

  /** Resolves once nothing is pending or running. */
  onIdle(): Promise<void> {
    if (this.pending.length === 0 && this.running.size === 0) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  /** Stops accepting work, drops pending jobs and aborts running ones. */
  async shutdown(): Promise<void> {
    this.stopped = true;
    this.pending.length = 0;
    for (const controller of this.running.values()) controller.abort();
    await this.onIdle();
  }

  private pump(): void {
    while (!this.stopped && this.running.size < this.concurrency && this.pending.length > 0) {
      const id = this.pending.shift()!;
      const controller = new AbortController();
      this.running.set(id, controller);
      void this.runner(id, controller.signal)
        .catch((error: unknown) => this.onRunnerError(id, error))
        .finally(() => {
          this.running.delete(id);
          this.pump();
          if (this.pending.length === 0 && this.running.size === 0) {
            const waiters = this.idleWaiters;
            this.idleWaiters = [];
            waiters.forEach((resolve) => resolve());
          }
        });
    }
  }
}
