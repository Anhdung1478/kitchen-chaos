import type { SlidingWindowLimiter } from "./auth/rateLimiter";
import { SessionService } from "./auth/sessionService";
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
  /** Login sessions; `startServer` runs its purge job on an interval. */
  sessions: SessionService;
}

export function createServices(deps: ServerDeps): Services {
  return {
    limiters: [],
    disposers: [],
    sessions: new SessionService({ prisma: deps.prisma, clock: deps.clock, random: deps.random }),
  };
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
