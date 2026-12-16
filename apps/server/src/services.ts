import { AuthService } from "./auth/authService";
import { createPasswordHasher, type PasswordHasher } from "./auth/password";
import type { SlidingWindowLimiter } from "./auth/rateLimiter";
import { SessionService } from "./auth/sessionService";
import type { ServerDeps } from "./deps";
import { MatchResultService } from "./persistence/matchResultService";
import { HistoryService } from "./profile/historyService";
import { ProfileService } from "./profile/profileService";
import { RoomManager } from "./rooms/RoomManager";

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
  /** Registration and login; its limiters are in `limiters`. */
  auth: AuthService;
  /** Argon2id password hashing. */
  passwords: PasswordHasher;
  /** Saves finished matches (one serializable, idempotent transaction each). */
  results: MatchResultService;
  /** Profile and settings reads and updates. */
  profiles: ProfileService;
  /** The signed-in user's own finished matches, cursor-paged. */
  history: HistoryService;
  /** The live rooms and every room timer; `Realtime.close()` calls `closeAll()`. */
  rooms: RoomManager;
}

export function createServices(deps: ServerDeps): Services {
  const passwords = createPasswordHasher();
  const auth = new AuthService({
    prisma: deps.prisma,
    clock: deps.clock,
    passwords,
    logger: deps.logger,
  });
  return {
    limiters: [...auth.limiters],
    disposers: [],
    sessions: new SessionService({ prisma: deps.prisma, clock: deps.clock, random: deps.random }),
    auth,
    passwords,
    results: new MatchResultService({
      prisma: deps.prisma,
      logger: deps.logger,
      clock: deps.clock,
    }),
    profiles: new ProfileService({ prisma: deps.prisma, catalog: deps.catalog }),
    history: new HistoryService({ prisma: deps.prisma }),
    rooms: new RoomManager({
      clock: deps.clock,
      random: deps.random,
      catalog: deps.catalog,
      logger: deps.logger,
    }),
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
