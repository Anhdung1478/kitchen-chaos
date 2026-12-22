import { LIMITS } from "../config/limits";
import type { ProgressService } from "../persistence/progressService";
import type { Room } from "../rooms/Room";
import type { RoomManager, RoomManagerListener } from "../rooms/RoomManager";
import { mergedProgress, NO_PROGRESS, type StageProgress } from "../rooms/stages";
import type { Clock, TimerHandle } from "../time/clock";
import type { Logger } from "../util/logger";

export interface ProgressReadsDeps {
  service: Pick<ProgressService, "load" | "unknown">;
  rooms: Pick<RoomManager, "mergeProgress" | "recordStars">;
  clock: Clock;
  logger: Logger;
}

/** The progress of a player, and whether it was read. Unread progress has nothing won. */
export interface ProgressRead {
  progress: StageProgress;
  read: boolean;
}

interface Retry {
  timer: TimerHandle | undefined;
}

/**
 * The reads of a player's progress around entering a room. A read has a time limit, so the player
 * is answered while their browser still waits. After a read that failed, `retry` tries again in the
 * background, `LIMITS.progressRetryDelaysMs` apart and then no more, until the player is removed
 * from the room (it must listen to the room manager).
 */
export class ProgressReads implements RoomManagerListener {
  readonly #deps: ProgressReadsDeps;
  /** By user id: the one background read each player can have. */
  readonly #retries = new Map<string, Retry>();
  /** By user id: who is entering a room, their read included, with what was saved meanwhile. */
  readonly #entering = new Map<string, StageProgress>();
  #stopped = false;

  constructor(deps: ProgressReadsDeps) {
    this.#deps = deps;
  }

  /** Never rejects: a failure, or a read over `LIMITS.progressReadTimeoutMs`, is logged. */
  async read(userId: string): Promise<ProgressRead> {
    try {
      return { progress: await this.#limited(userId), read: true };
    } catch (error) {
      this.#deps.logger.error("reading a player's progress failed", {
        userId,
        error: error instanceof Error ? error.message : typeof error,
      });
      return { progress: this.#deps.service.unknown, read: false };
    }
  }

  /**
   * Reads for a player who is entering a room and hands the result to `enter`. One per user at a
   * time, so requests cannot pile up reads on a stalled database: null, with nothing read, while
   * another is pending.
   */
  async whileEntering<T>(userId: string, enter: (read: ProgressRead) => T): Promise<T | null> {
    if (this.#entering.has(userId)) return null;
    this.#entering.set(userId, NO_PROGRESS);
    try {
      const { progress, read } = await this.read(userId);
      // The read may have begun before a match was saved, and that match found no room to tell.
      const saved = this.#entering.get(userId) ?? NO_PROGRESS;
      return enter({ progress: mergedProgress(progress, saved), read });
    } finally {
      this.#entering.delete(userId);
    }
  }

  /** A saved match: the player's stars on its level, for the room they are in or are entering. */
  recordStars(userId: string, levelId: string, stars: number): void {
    const saved = this.#entering.get(userId);
    if (saved !== undefined) {
      const won: StageProgress = { bestStars: { [levelId]: stars }, allOpen: false };
      this.#entering.set(userId, mergedProgress(saved, won));
    }
    this.#deps.rooms.recordStars(userId, levelId, stars);
  }

  /** For a player who is now in a room with unread progress. */
  retry(userId: string): void {
    if (this.#stopped) return;
    this.#cancel(userId);
    const retry: Retry = { timer: undefined };
    this.#retries.set(userId, retry);
    this.#schedule(userId, retry, 0);
  }

  /** Shutdown: no read starts afterwards and no result is applied. */
  stop(): void {
    this.#stopped = true;
    for (const userId of [...this.#retries.keys()]) this.#cancel(userId);
  }

  roomChanged(): void {
    // Nothing: only removals matter.
  }

  playerRemoved(_room: Room, userId: string): void {
    this.#cancel(userId);
  }

  roomClosed(_room: Room, _reason: string, formerUserIds: readonly string[]): void {
    for (const userId of formerUserIds) this.#cancel(userId);
  }

  #schedule(userId: string, retry: Retry, attempt: number): void {
    const delay = LIMITS.progressRetryDelaysMs[attempt];
    if (delay === undefined) {
      this.#retries.delete(userId);
      this.#deps.logger.warn("giving up reading a player's progress", { userId });
      return;
    }
    retry.timer = this.#deps.clock.setTimeout(() => {
      void this.read(userId).then(({ progress, read }) => {
        // Cancelled, or replaced by a later one, while the read was running.
        if (this.#retries.get(userId) !== retry) return;
        if (!read) {
          this.#schedule(userId, retry, attempt + 1);
          return;
        }
        this.#retries.delete(userId);
        this.#deps.rooms.mergeProgress(userId, progress);
      });
    }, delay);
  }

  #cancel(userId: string): void {
    const timer = this.#retries.get(userId)?.timer;
    if (timer !== undefined) this.#deps.clock.clearTimeout(timer);
    this.#retries.delete(userId);
  }

  /** The read, or a rejection at the time limit. What settles later is ignored. */
  #limited(userId: string): Promise<StageProgress> {
    const { service, clock } = this.#deps;
    return new Promise((resolve, reject) => {
      const timer = clock.setTimeout(
        () => reject(new Error("the progress read timed out")),
        LIMITS.progressReadTimeoutMs,
      );
      service.load(userId).then(
        (progress) => {
          clock.clearTimeout(timer);
          resolve(progress);
        },
        (error: unknown) => {
          clock.clearTimeout(timer);
          reject(error instanceof Error ? error : new Error(typeof error));
        },
      );
    });
  }
}
