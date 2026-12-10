import type { SlidingWindowLimiter } from "./auth/rateLimiter";
import type { ServerDeps } from "./deps";

/** The server's services. Later tasks add fields. */
export interface Services {
  /** Every rate limiter in the server; `startServer` prunes them all on an interval. */
  limiters: SlidingWindowLimiter[];
  /**
   * Stop functions for whatever the services started (timers, intervals). `close()` runs them all,
   * so no timer survives a closed server. Whoever starts a recurring job pushes its stop function here.
   */
  disposers: Array<() => void>;
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- used by the tasks that add services
export function createServices(_deps: ServerDeps): Services {
  return { limiters: [], disposers: [] };
}

/** Runs every stop function once, last registered first. One that throws does not stop the rest. */
export function disposeServices(services: Services): void {
  const disposers = services.disposers.splice(0).reverse();
  const failures: unknown[] = [];
  for (const dispose of disposers) {
    try {
      dispose();
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) {
    throw new AggregateError(failures, "Some services failed to stop");
  }
}
