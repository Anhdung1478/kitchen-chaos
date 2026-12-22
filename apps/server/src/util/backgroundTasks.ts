import type { Clock } from "../time/clock";
import type { Logger } from "./logger";

/**
 * Work that goes on after its request was answered. Tasks with the same key run one after another
 * in the order they were started; others run side by side. A task that throws is logged by class
 * and never becomes an unhandled rejection. `drain` waits for the running tasks at shutdown and
 * `stop` aborts what is left.
 */
export class BackgroundTasks {
  /** The last task of each key, which settles after all the earlier ones of that key. */
  private readonly tails = new Map<string, Promise<void>>();
  private readonly drains = new Set<() => void>();
  private readonly abort = new AbortController();
  private running = 0;

  constructor(
    private readonly name: string,
    private readonly clock: Clock,
    private readonly logger: Logger,
  ) {}

  /** Starts `task` after the caller's current synchronous work. Does nothing once stopped. */
  run(key: string, task: (signal: AbortSignal) => Promise<void>): void {
    const { signal } = this.abort;
    if (signal.aborted) return;
    this.running += 1;
    const tail = (this.tails.get(key) ?? Promise.resolve())
      .then(() => (signal.aborted ? undefined : task(signal)))
      .catch((error: unknown) => {
        this.logger.error("a background task failed", {
          task: this.name,
          errorClass: error instanceof Error ? error.constructor.name : typeof error,
        });
      })
      .then(() => {
        if (this.tails.get(key) === tail) this.tails.delete(key);
        this.running -= 1;
        if (this.running === 0) for (const done of [...this.drains]) done();
      });
    this.tails.set(key, tail);
  }

  /** The tasks started and not finished yet. */
  pendingCount(): number {
    return this.running;
  }

  /** Resolves as soon as no task is left, or after `timeoutMs` on the clock. */
  drain(timeoutMs: number): Promise<void> {
    if (this.running === 0) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const done = (): void => {
        this.clock.clearTimeout(timer);
        this.drains.delete(done);
        resolve();
      };
      const timer = this.clock.setTimeout(done, timeoutMs);
      this.drains.add(done);
    });
  }

  /** Aborts the running tasks, skips the waiting ones and refuses new ones. Idempotent. */
  stop(): void {
    if (this.abort.signal.aborted) return;
    if (this.running > 0) {
      this.logger.warn("background tasks were stopped before they finished", {
        task: this.name,
        count: this.running,
      });
    }
    this.abort.abort();
    for (const done of [...this.drains]) done();
  }
}
