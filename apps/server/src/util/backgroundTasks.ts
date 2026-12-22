import type { Clock } from "../time/clock";
import type { Logger } from "./logger";

type Task = (signal: AbortSignal) => Promise<void>;

export interface BackgroundTasksOptions {
  /** Named in the log lines. */
  name: string;
  clock: Clock;
  logger: Logger;
  /** The most tasks running at once. */
  concurrency: number;
  /** The most tasks waiting for their turn; more are refused. */
  maxWaiting: number;
}

/**
 * Work that goes on after its request was answered, bounded in number: at most `concurrency` tasks
 * run and `maxWaiting` wait, first come first served. Tasks with the same key run one after another
 * in the order they were given. A task that throws is logged by class and never becomes an
 * unhandled rejection. `drain` waits for the tasks at shutdown and `stop` aborts what is left.
 */
export class BackgroundTasks {
  private readonly waiting: { key: string; task: Task }[] = [];
  private readonly runningKeys = new Set<string>();
  private readonly drains = new Set<() => void>();
  private readonly abort = new AbortController();

  constructor(private readonly options: BackgroundTasksOptions) {}

  /** Accepts `task`, which starts after the caller's current synchronous work at the earliest. */
  run(key: string, task: Task): "accepted" | "full" | "stopped" {
    if (this.abort.signal.aborted) return "stopped";
    if (this.canStart(key)) this.start(key, task);
    else if (this.waiting.length >= this.options.maxWaiting) return "full";
    else this.waiting.push({ key, task });
    return "accepted";
  }

  /** The tasks accepted and not finished yet. */
  pendingCount(): number {
    return this.runningKeys.size + this.waiting.length;
  }

  /** Resolves as soon as no task is left, or after `timeoutMs` on the clock. */
  drain(timeoutMs: number): Promise<void> {
    if (this.pendingCount() === 0) return Promise.resolve();
    const { clock } = this.options;
    return new Promise<void>((resolve) => {
      const done = (): void => {
        clock.clearTimeout(timer);
        this.drains.delete(done);
        resolve();
      };
      const timer = clock.setTimeout(done, timeoutMs);
      this.drains.add(done);
    });
  }

  /** Aborts the running tasks, drops the waiting ones and refuses new ones. Idempotent. */
  stop(): void {
    if (this.abort.signal.aborted) return;
    if (this.pendingCount() > 0) {
      this.options.logger.warn("background tasks were stopped before they finished", {
        task: this.options.name,
        count: this.pendingCount(),
      });
    }
    this.waiting.length = 0;
    this.abort.abort();
    for (const done of [...this.drains]) done();
  }

  /** One task per key runs at a time, so the running keys are also the running tasks. */
  private canStart(key: string): boolean {
    return this.runningKeys.size < this.options.concurrency && !this.runningKeys.has(key);
  }

  private start(key: string, task: Task): void {
    const { signal } = this.abort;
    this.runningKeys.add(key);
    void Promise.resolve()
      .then(() => (signal.aborted ? undefined : task(signal)))
      .catch((error: unknown) => {
        this.options.logger.error("a background task failed", {
          task: this.options.name,
          errorClass: error instanceof Error ? error.constructor.name : typeof error,
        });
      })
      .then(() => {
        this.runningKeys.delete(key);
        this.startNext();
        if (this.pendingCount() === 0) for (const done of [...this.drains]) done();
      });
  }

  private startNext(): void {
    for (;;) {
      const index = this.waiting.findIndex(({ key }) => this.canStart(key));
      const [next] = index === -1 ? [] : this.waiting.splice(index, 1);
      if (next === undefined) return;
      this.start(next.key, next.task);
    }
  }
}
