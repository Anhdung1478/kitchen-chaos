import type {
  EmptyPayload,
  GameEvent,
  InputMsg,
  MatchResult,
  MatchServerEvents,
  MatchStart,
  Snapshot,
} from "@kc/shared";
import type { MatchLauncher } from "../realtime/roomHandlers";
import type { Room } from "../rooms/Room";
import type { RoomManager, RoomManagerListener } from "../rooms/RoomManager";
import type { Clock } from "../time/clock";
import type { Logger } from "../util/logger";
import type { RandomSource } from "../util/random";
import type { MatchEngine, MatchPlayerInit } from "./engine";
import type { InputVerdict } from "./inputGate";
import { MatchRunner, type MatchSink } from "./MatchRunner";

/** The match events, plus `room:none`, which is also sent to a player whose broken room was closed. */
type OutEvents = MatchServerEvents & { "room:none": (payload: EmptyPayload) => void };
type MatchPayload<K extends keyof OutEvents> = Parameters<OutEvents[K]>[0];

/** How match events reach the players: one user's current socket, or a room's channel. */
export interface MatchOutbound {
  toUser<K extends keyof OutEvents>(userId: string, event: K, payload: MatchPayload<K>): void;
  toRoom<K extends "match:events" | "match:end">(
    code: string,
    event: K,
    payload: MatchPayload<K>,
  ): void;
}

/** A match that ended normally. `result.players[]` carries each player's chef id (D-1). */
export interface MatchEndedInfo {
  roomCode: string;
  result: MatchResult;
  startedAt: Date;
  endedAt: Date;
}

export interface MatchCoordinatorDeps {
  engine: MatchEngine;
  clock: Clock;
  random: RandomSource;
  rooms: RoomManager;
  out: MatchOutbound;
  logger: Logger;
}

/** The seed is drawn below this bound (a positive 31-bit integer). */
const SEED_BOUND = 2 ** 31 - 1;

interface ActiveMatch {
  readonly code: string;
  readonly matchId: string;
  readonly runner: MatchRunner;
  readonly userBySlot: ReadonlyMap<number, string>;
  readonly slotByUser: ReadonlyMap<string, number>;
  /** `sink.ended` has run: the result was delivered. */
  ended: boolean;
}

function errorClass(error: unknown): string {
  return error instanceof Error ? error.constructor.name : typeof error;
}

/**
 * Ties the rooms to the match runners (network-protocol.md §3–§4): one runner per room, started
 * when the room enters its countdown (`launch`), its output sent to the room's players, the room's
 * phase moved to `playing` and `results` by the match, and the match abandoned when the room
 * closes. Inputs reach a runner only through `submitInput` with the sender's own user id, so a
 * client can only ever drive its own slot.
 *
 * A match whose loop fails (a throw in the engine's `tick` or `snapshot`) is stopped and its room
 * returns to the lobby with no result; other matches and the process are not affected.
 */
export class MatchCoordinator implements MatchLauncher, RoomManagerListener {
  readonly #deps: MatchCoordinatorDeps;
  /** By room code. */
  readonly #matches = new Map<string, ActiveMatch>();
  readonly #results = new Map<string, MatchResult>();
  readonly #endedListeners: ((info: MatchEndedInfo) => void)[] = [];
  #closed = false;

  constructor(deps: MatchCoordinatorDeps) {
    this.#deps = deps;
  }

  onMatchEnded(listener: (info: MatchEndedInfo) => void): void {
    this.#endedListeners.push(listener);
  }

  /**
   * Starts the match of a room that just entered its countdown (`room.matchId`), with the room's
   * players (all connected after `beginMatch`) in slot order, and sends every player their own
   * `match:start`. A previous runner of the room is stopped first. Never throws: a match that
   * cannot start is logged and its room returns to the lobby. Does nothing after `stopAll`.
   */
  launch(room: Room): void {
    if (this.#closed) return;
    const { code, matchId } = room;
    this.#forget(code);
    if (matchId === null) {
      this.#deps.logger.error("launch called for a room without a match id", { room: code });
      return;
    }
    const players: MatchPlayerInit[] = room.players().map((p) => ({
      slot: p.slot,
      userId: p.userId,
      chefId: p.chefId,
      displayName: p.displayName,
    }));
    const { engine, clock, logger, random } = this.#deps;
    const holder: { active?: ActiveMatch } = {};
    const runner = new MatchRunner({
      engine,
      clock,
      logger,
      sink: this.#sinkFor(code, () => holder.active),
      onError: (error) => {
        if (holder.active) this.#failed(holder.active, error);
      },
    });
    const active: ActiveMatch = {
      code,
      matchId,
      runner,
      userBySlot: new Map(players.map((p) => [p.slot, p.userId])),
      slotByUser: new Map(players.map((p) => [p.userId, p.slot])),
      ended: false,
    };
    holder.active = active;
    this.#matches.set(code, active);
    try {
      runner.start({ matchId, levelId: room.levelId, players, seed: random.int(SEED_BOUND) });
      const starts = players.map((p) => [p.userId, runner.matchStartFor(p.slot)] as const);
      for (const [userId, start] of starts)
        this.#send(() => this.#deps.out.toUser(userId, "match:start", start));
    } catch (error) {
      runner.stop();
      this.#failed(active, error);
    }
  }

  /** A keyframe for `room:resync`: only while the user's room is in its countdown or playing. */
  keyframeFor(userId: string): Snapshot | undefined {
    const found = this.#live(userId);
    if (!found) return undefined;
    try {
      return found.active.runner.keyframeFor(found.slot);
    } catch (error) {
      this.#deps.logger.error("building a keyframe failed", { errorClass: errorClass(error) });
      return undefined;
    }
  }

  /** `match:start` from the current state (a rejoin): only during the countdown or play. */
  matchStartFor(userId: string): MatchStart | undefined {
    const found = this.#live(userId);
    if (!found) return undefined;
    try {
      return found.active.runner.matchStartFor(found.slot);
    } catch (error) {
      this.#deps.logger.error("building a match start failed", { errorClass: errorClass(error) });
      return undefined;
    }
  }

  /**
   * A slot owner's socket connected during the countdown or play (a rejoin, a page reload or a
   * quick transport reconnect). Unless they were still marked connected (`wasConnected`: this
   * socket took over a live one), their slot is marked connected first, so core queues
   * `playerBack` for the next tick and resets the input sequence to the keyframe's `ack`. Then,
   * in the same synchronous block, they are ALWAYS sent `match:start` built from the current
   * state: the client's match runtime sends no inputs after a disconnect until a new
   * `match:start` arrives (ruling). The keyframe is off-rhythm, so the slot's next broadcast is
   * full. Nothing happens outside the countdown and play.
   */
  playerConnected(userId: string, wasConnected: boolean): void {
    const found = this.#live(userId);
    if (!found) return;
    const { active, slot } = found;
    if (!wasConnected) {
      try {
        active.runner.setConnected(slot, true);
      } catch (error) {
        // Still try to send the match state below: otherwise this client stays frozen.
        this.#deps.logger.error("bringing a player back failed", {
          room: active.code,
          errorClass: errorClass(error),
        });
      }
    }
    let start: MatchStart;
    try {
      start = active.runner.matchStartFor(slot);
    } catch (error) {
      this.#deps.logger.error("building a returning player's match start failed", {
        room: active.code,
        errorClass: errorClass(error),
      });
      return;
    }
    this.#send(() => this.#deps.out.toUser(userId, "match:start", start));
  }

  /**
   * A slot owner's current socket went away during the countdown or play: the slot is held, the
   * chef stops (no inputs), core queues `playerLeft` for the next tick and drops a held item after
   * 3 s, and the slot gets no snapshots until the player is back.
   */
  playerDisconnected(userId: string): void {
    const found = this.#live(userId);
    if (!found) return;
    try {
      found.active.runner.setConnected(found.slot, false);
    } catch (error) {
      this.#deps.logger.error("marking a player disconnected failed", {
        room: found.active.code,
        errorClass: errorClass(error),
      });
    }
  }

  /**
   * `room:leave` during the countdown or play, called while the user is still in the room (just
   * before `rooms.leave`): the chef is removed for good (core drops its held item at once and
   * queues `playerLeft`), and the slot gets no further snapshots. The player stays in the result.
   * Ignored when `slot` is not the user's slot in the room's current match.
   */
  playerLeft(userId: string, slot: number): void {
    const found = this.#live(userId);
    if (!found || found.slot !== slot) return;
    try {
      found.active.runner.removePlayer(slot);
    } catch (error) {
      this.#deps.logger.error("removing a player from the match failed", {
        room: found.active.code,
        errorClass: errorClass(error),
      });
    }
  }

  /** Hands the input to the runner for the user's own slot; `not_in_match` without one. */
  submitInput(userId: string, input: InputMsg): InputVerdict {
    const room = this.#deps.rooms.findByUser(userId);
    if (!room) return "not_in_match";
    const active = this.#matches.get(room.code);
    const slot = active?.slotByUser.get(userId);
    if (!active || slot === undefined || room.matchId !== active.matchId) return "not_in_match";
    return active.runner.submitInput(slot, input);
  }

  lastResult(roomCode: string): MatchResult | undefined {
    return this.#results.get(roomCode);
  }

  runnerFor(roomCode: string): MatchRunner | undefined {
    return this.#matches.get(roomCode)?.runner;
  }

  /** Shutdown: stops every runner (no result, no sink call) and refuses later launches. */
  stopAll(): void {
    this.#closed = true;
    for (const active of this.#matches.values()) active.runner.stop();
    this.#matches.clear();
    this.#results.clear();
  }

  // ---------------------------------------------------------------- RoomManagerListener

  /** Back in the lobby, the room's finished match and its result are forgotten. */
  roomChanged(room: Room): void {
    if (room.phase === "lobby") this.#forget(room.code);
  }

  /** The room is gone: its match is abandoned (not ended, not saved). */
  roomClosed(room: Room): void {
    this.#forget(room.code);
  }

  /**
   * Nothing to do: `room:leave` mid-match removes the chef through `playerLeft`, other removals
   * happen outside a match, and the sink sends a match's output only to users still in its room.
   */
  playerRemoved(): void {
    // See above.
  }

  // ---------------------------------------------------------------- internals

  /** The user's match while their room is in countdown or playing, with their slot. */
  #live(userId: string): { active: ActiveMatch; slot: number } | undefined {
    const room = this.#deps.rooms.findByUser(userId);
    if (!room || (room.phase !== "countdown" && room.phase !== "playing")) return undefined;
    const active = this.#matches.get(room.code);
    const slot = active?.slotByUser.get(userId);
    if (!active || slot === undefined || active.matchId !== room.matchId) return undefined;
    if (!active.runner.running) return undefined;
    return { active, slot };
  }

  #forget(code: string): void {
    this.#matches.get(code)?.runner.stop();
    this.#matches.delete(code);
    this.#results.delete(code);
  }

  /** Sends to sockets; a failed send is logged, never thrown into the match loop. */
  #send(send: () => void): void {
    try {
      send();
    } catch (error) {
      this.#deps.logger.error("sending a match event failed", { errorClass: errorClass(error) });
    }
  }

  #sinkFor(code: string, current: () => ActiveMatch | undefined): MatchSink {
    const { out, rooms } = this.#deps;
    /** The match, while it is still the room's current one. */
    const mine = (): ActiveMatch | undefined => {
      const active = current();
      return active && this.#matches.get(code) === active ? active : undefined;
    };
    /**
     * The player of `slot`, while they are still in the match's room. A player who left keeps
     * their roster entry, but their current socket may be in another room by now: it must get
     * nothing more from this match.
     */
    const member = (active: ActiveMatch, slot: number): string | undefined => {
      const userId = active.userBySlot.get(slot);
      return userId !== undefined && rooms.findByUser(userId)?.code === code ? userId : undefined;
    };
    return {
      snapshot: (slot: number, snap: Snapshot) => {
        const active = mine();
        const userId = active && member(active, slot);
        if (userId !== undefined) this.#send(() => out.toUser(userId, "match:snap", snap));
      },
      events: (events: GameEvent[], onlySlot: number | null) => {
        const active = mine();
        if (!active) return;
        if (onlySlot === null) {
          this.#send(() => out.toRoom(code, "match:events", events));
          return;
        }
        const userId = member(active, onlySlot);
        if (userId !== undefined) this.#send(() => out.toUser(userId, "match:events", events));
      },
      playing: () => {
        if (mine()) rooms.markPlaying(code);
      },
      ended: (result: MatchResult) => {
        const active = mine();
        if (!active) return;
        active.ended = true;
        this.#send(() => out.toRoom(code, "match:end", result));
        rooms.markResults(code);
        this.#results.set(code, result);
        const info: MatchEndedInfo = {
          roomCode: code,
          result,
          startedAt: active.runner.startedAt,
          endedAt: active.runner.endedAt ?? new Date(this.#deps.clock.now()),
        };
        for (const listener of [...this.#endedListeners]) {
          try {
            listener(info);
          } catch (error) {
            this.#deps.logger.error("a match-ended listener failed", {
              room: code,
              errorClass: errorClass(error),
            });
          }
        }
      },
    };
  }

  /**
   * The match failed (its loop threw, or it could not start). If its room still shows the match
   * in countdown or play (always, unless the failure came after the room reached `results`), the
   * match is forgotten and the room is walked back to the lobby through the manager's own
   * transitions (countdown → playing → results → lobby), so no room stays stuck in a match that no
   * longer runs. A failure after the room reached `results` (the result was delivered) is only
   * logged.
   */
  #failed(active: ActiveMatch, error: unknown): void {
    const { code } = active;
    const { rooms, logger } = this.#deps;
    const stuck = (): boolean => {
      const room = rooms.get(code);
      return (
        room !== undefined &&
        room.matchId === active.matchId &&
        (room.phase === "countdown" || room.phase === "playing")
      );
    };
    if (active.ended && !stuck()) {
      logger.error("match failed after its end", { room: code, errorClass: errorClass(error) });
      return;
    }
    logger.error(
      active.ended
        ? "match failed after its end; the room returns to the lobby"
        : "match failed; the room returns to the lobby",
      { room: code, matchId: active.matchId, errorClass: errorClass(error) },
    );
    if (this.#matches.get(code) !== active) return;
    this.#forget(code);
    try {
      const room = rooms.get(code);
      if (!room || !stuck()) return;
      rooms.markPlaying(code);
      rooms.markResults(code);
      rooms.backToLobby(room.hostUserId);
    } catch (recoveryError) {
      this.#deps.logger.error("returning a failed match's room to the lobby failed", {
        room: code,
        errorClass: errorClass(recoveryError),
      });
      this.#closeStuckRoom(code);
    }
  }

  /**
   * Last resort when walking a failed match's room back to the lobby failed: the room is closed
   * by removing every player (the last one out deletes it), so rejoiners get `room:none`, and each
   * connected player is told with `room:none` at once; nobody is left on a dead game screen.
   */
  #closeStuckRoom(code: string): void {
    const { rooms, logger } = this.#deps;
    try {
      const room = rooms.get(code);
      if (!room) return;
      const connected = room.players().filter((p) => p.connected);
      for (const player of [...room.players()]) rooms.leave(player.userId);
      // After the removal, so a resync cannot find the room again; each send is isolated.
      for (const player of connected) {
        try {
          this.#deps.out.toUser(player.userId, "room:none", {});
        } catch (error) {
          logger.error("telling a player their room closed failed", {
            room: code,
            errorClass: errorClass(error),
          });
        }
      }
    } catch (error) {
      logger.error("closing a failed match's room failed", {
        room: code,
        errorClass: errorClass(error),
      });
    }
  }
}
