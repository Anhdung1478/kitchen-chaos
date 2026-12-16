import { LIMITS } from "../config/limits";
import type { MatchEndedInfo } from "../match/MatchCoordinator";
import type { Clock, TimerHandle } from "../time/clock";
import type { Logger } from "../util/logger";
import {
  InvalidMatchResultError,
  type MatchResultService,
  type SaveOutcome,
} from "./matchResultService";

/** How many finished matches the saver remembers (for `outcomeFor` and the duplicate guard). */
const REMEMBERED_MATCHES = 500;

type Known = SaveOutcome | "pending" | "given_up";

interface Job {
  info: MatchEndedInfo;
  /** The retries used so far. */
  retries: number;
  /** True while a `save` call has not settled. */
  inFlight: boolean;
}

interface RoomQueue {
  active: Job | undefined;
  waiting: Job[];
}

export interface ResultSaverDeps {
  service: Pick<MatchResultService, "save">;
  clock: Clock;
  logger: Logger;
  /** Called once per match, after its save succeeded (`saved` or `already_saved`). Must not throw. */
  notify: (info: MatchEndedInfo, outcome: SaveOutcome) => void;
}

function errorClass(error: unknown): string {
  return error instanceof Error ? error.constructor.name : typeof error;
}

/**
 * Saves each finished match once (`enqueue`), retrying a failed save after the delays in
 * `LIMITS.saveRetryDelaysMs` on the injected clock. A retry reuses the SAME result object, so the
 * match id never changes. One save is in flight per room; a room's later match waits for the
 * earlier one, so matches are saved in play order. An `InvalidMatchResultError` is a bug: no
 * retry. Only error classes are logged (a Prisma message can hold query arguments). A failure
 * never throws out of the saver.
 */
export class ResultSaver {
  readonly #deps: ResultSaverDeps;
  readonly #known = new Map<string, Known>();
  readonly #rooms = new Map<string, RoomQueue>();
  readonly #timers = new Set<TimerHandle>();
  readonly #drains = new Set<() => void>();
  #pending = 0;
  #stopped = false;

  constructor(deps: ResultSaverDeps) {
    this.#deps = deps;
  }

  /** Saves the match now, unless its id was already enqueued. Never throws. */
  enqueue(info: MatchEndedInfo): void {
    if (this.#stopped) return;
    const { matchId } = info.result;
    if (this.#known.has(matchId)) return;
    this.#known.set(matchId, "pending");
    this.#pending += 1;
    const job: Job = { info, retries: 0, inFlight: false };
    let queue = this.#rooms.get(info.roomCode);
    if (queue === undefined) {
      queue = { active: undefined, waiting: [] };
      this.#rooms.set(info.roomCode, queue);
    }
    if (queue.active !== undefined) {
      queue.waiting.push(job);
      return;
    }
    this.#start(queue, job);
  }

  /** The outcome of a saved match, or undefined while it is not saved (or never was). */
  outcomeFor(matchId: string): SaveOutcome | undefined {
    const known = this.#known.get(matchId);
    return known === undefined || typeof known === "string" ? undefined : known;
  }

  /** Matches in flight, waiting for a retry, or queued behind another of their room. */
  pendingCount(): number {
    return this.#pending;
  }

  /**
   * Resolves as soon as no match is pending or in flight, or after `timeoutMs` on the clock,
   * whichever comes first. It does not stop retries: jobs keep their schedule meanwhile.
   */
  drain(timeoutMs: number): Promise<void> {
    if (this.#pending === 0) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const done = (): void => {
        this.#deps.clock.clearTimeout(timer);
        this.#timers.delete(timer);
        this.#drains.delete(done);
        resolve();
      };
      const timer = this.#deps.clock.setTimeout(done, timeoutMs);
      this.#timers.add(timer);
      this.#drains.add(done);
    });
  }

  /**
   * Cancels every retry; nothing is saved or sent afterwards. Idempotent. Logs (match id only) each
   * match it abandons; a save in flight is logged when it settles and its outcome is dropped.
   */
  stop(): void {
    if (this.#stopped) return;
    this.#stopped = true;
    for (const queue of this.#rooms.values()) {
      for (const job of [queue.active, ...queue.waiting]) {
        if (job === undefined || job.inFlight) continue;
        this.#deps.logger.warn("a match result was not saved before shutdown", {
          matchId: job.info.result.matchId,
        });
      }
    }
    for (const done of [...this.#drains]) done();
    for (const timer of this.#timers) this.#deps.clock.clearTimeout(timer);
    this.#timers.clear();
    this.#rooms.clear();
    this.#pending = 0;
  }

  #start(queue: RoomQueue, job: Job): void {
    queue.active = job;
    void this.#attempt(queue, job);
  }

  async #attempt(queue: RoomQueue, job: Job): Promise<void> {
    const { info } = job;
    const { matchId } = info.result;
    const { logger } = this.#deps;
    let outcome: SaveOutcome;
    job.inFlight = true;
    try {
      outcome = await this.#deps.service.save(info.result, info.startedAt, info.endedAt);
    } catch (error) {
      job.inFlight = false;
      if (this.#stopped) {
        this.#droppedAfterStop(matchId);
        return;
      }
      if (error instanceof InvalidMatchResultError) {
        logger.error("a match result is invalid and was not saved", {
          matchId,
          errorClass: errorClass(error),
        });
        this.#finish(queue, job, "given_up");
        return;
      }
      const delay = LIMITS.saveRetryDelaysMs[job.retries];
      if (delay === undefined) {
        logger.error("saving a match result failed; giving up", {
          matchId,
          attempts: job.retries + 1,
          errorClass: errorClass(error),
        });
        this.#finish(queue, job, "given_up");
        return;
      }
      job.retries += 1;
      logger.warn("saving a match result failed; will retry", {
        matchId,
        retry: job.retries,
        delayMs: delay,
        errorClass: errorClass(error),
      });
      const timer = this.#deps.clock.setTimeout(() => {
        this.#timers.delete(timer);
        void this.#attempt(queue, job);
      }, delay);
      this.#timers.add(timer);
      return;
    }
    job.inFlight = false;
    if (this.#stopped) {
      this.#droppedAfterStop(matchId);
      return;
    }
    this.#finish(queue, job, outcome);
    try {
      this.#deps.notify(info, outcome);
    } catch (error) {
      logger.error("announcing a saved match failed", { matchId, errorClass: errorClass(error) });
    }
  }

  #droppedAfterStop(matchId: string): void {
    this.#deps.logger.warn("a save settled after shutdown; its outcome was dropped", { matchId });
  }

  #finish(queue: RoomQueue, job: Job, result: SaveOutcome | "given_up"): void {
    this.#known.set(job.info.result.matchId, result);
    this.#pending -= 1;
    this.#forgetOldest();
    queue.active = undefined;
    const next = queue.waiting.shift();
    if (next !== undefined) this.#start(queue, next);
    else this.#rooms.delete(job.info.roomCode);
    if (this.#pending === 0) for (const done of [...this.#drains]) done();
  }

  #forgetOldest(): void {
    if (this.#known.size <= REMEMBERED_MATCHES) return;
    for (const [id, value] of this.#known) {
      if (this.#known.size <= REMEMBERED_MATCHES) return;
      if (value !== "pending") this.#known.delete(id);
    }
  }
}
