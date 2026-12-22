import { furthestOpenStage } from "@kc/game-content";
import type { RoomPhase } from "@kc/shared";
import { LIMITS } from "../config/limits";
import type { ContentCatalog } from "../content/catalog";
import type { Clock, TimerHandle } from "../time/clock";
import type { Logger } from "../util/logger";
import type { RandomSource } from "../util/random";
import { generateRoomCode, normalizeRoomCode, RoomCodeExhaustedError } from "./codes";
import {
  Room,
  type RoomErrorCode,
  type RoomMember,
  type RoomOutcome,
  type RoomPlayerState,
} from "./Room";
import { NO_PROGRESS, type StageProgress } from "./stages";

// The registry of live rooms, the one-room-per-user index and every room timer
// (network-protocol.md §3 "Lifecycle rules"). Pure: no sockets or database.

// Lobby host migration has no timer of its own: a host who stays disconnected in the lobby loses
// the slot when the hold expires, and the removal passes the role on. That is "migration after
// hostMigrationMs" only while the two durations are equal.
if (LIMITS.lobbySlotHoldMs !== LIMITS.hostMigrationMs) {
  throw new Error(
    "LIMITS.lobbySlotHoldMs must equal LIMITS.hostMigrationMs: lobby host migration happens " +
      "through the host's slot hold (rooms/RoomManager.ts).",
  );
}

/** Why a player left a room without leaving it themselves (or `left` when they did). */
export type RoomRemovalReason = "left" | "slot_expired" | "dropped_after_match";

/**
 * Hears about room changes. Calls arrive after the manager's own state is final (index updated,
 * timers set), in the order the changes happened, so a listener may read or call back into the
 * manager. A listener that throws is logged; the other listeners still run. No call is made
 * after `closeAll`.
 */
export interface RoomManagerListener {
  /** The room changed; it is live (never called for a deleted room). */
  roomChanged(room: Room): void;
  /**
   * The chosen stage is not open for the new host, so it changed. Comes after that change's
   * `roomChanged`.
   */
  levelChanged?(room: Room): void;
  /**
   * The room was deleted: it is dead, use only `room.code`. `formerUserIds` are the players it
   * still had (already unindexed).
   */
  roomClosed(room: Room, reason: "idle" | "empty", formerUserIds: readonly string[]): void;
  /**
   * A player lost their slot; they are no longer in the room or the index. The room may be dead
   * (the removal emptied it, and `roomClosed` follows): use only `room.code`.
   */
  playerRemoved(room: Room, userId: string, reason: RoomRemovalReason): void;
}

/** What `backToLobby` did: the room is back in the lobby, or it was closed because nobody was left. */
export type BackToLobbyResult = { closed: false; room: Room } | { closed: true; code: string };

/** A timer the state calls for: `key` names the condition, `dueAt` is when it fires. */
interface Want {
  key: string;
  dueAt: number;
}

interface Armed extends Want {
  handle: TimerHandle;
}

/**
 * A live (or just deleted) room and its timers, by slot: "idle", "empty", "host" and
 * "hold:<userId>". One timer per slot.
 */
interface Entry {
  readonly code: string;
  readonly room: Room;
  live: boolean;
  readonly timers: Map<string, Armed>;
  /** When the room last started having nobody connected; null while someone is. */
  emptySince: number | null;
  /** `slot#key` of timers whose body threw: not re-armed until the room changes again. */
  readonly failed: Set<string>;
}

type Notice =
  | { kind: "changed"; entry: Entry }
  | { kind: "level"; entry: Entry }
  | { kind: "closed"; entry: Entry; reason: "idle" | "empty"; formerUserIds: readonly string[] }
  | { kind: "removed"; entry: Entry; userId: string; reason: RoomRemovalReason };

const HOLD = "hold:";

function ok<T>(value: T): RoomOutcome<T> {
  return { ok: true, value };
}

function fail(code: RoomErrorCode): { ok: false; code: RoomErrorCode } {
  return { ok: false, code };
}

// Each timer kind is a function of the room's state and of times stored when a condition began,
// never of "now": a re-evaluation (an early firing, a re-sync) always yields the same due time.

/** A lobby closes `idleLobbyMs` after its last activity. */
function idleWant(room: Room): Want | null {
  if (room.phase !== "lobby") return null;
  return { key: `idle@${room.lastActivityAt}`, dueAt: room.lastActivityAt + LIMITS.idleLobbyMs };
}

/** A player disconnected in the lobby loses the slot `lobbySlotHoldMs` after the disconnect. */
function holdWant(room: Room, player: RoomPlayerState): Want | null {
  if (room.phase !== "lobby" || player.disconnectedAt === null) return null;
  const at = player.disconnectedAt;
  return { key: `hold@${at}`, dueAt: at + LIMITS.lobbySlotHoldMs };
}

/**
 * In results, a host disconnected for `hostMigrationMs` passes the role on, once someone is
 * connected to take it (in the lobby the host's slot hold covers migration; during a match the
 * host has no powers).
 */
function hostWant(room: Room): Want | null {
  if (room.phase !== "results") return null;
  const host = room.player(room.hostUserId);
  if (host?.disconnectedAt == null || room.connectedPlayers().length === 0) return null;
  return {
    key: `host:${host.userId}@${host.disconnectedAt}`,
    dueAt: host.disconnectedAt + LIMITS.hostMigrationMs,
  };
}

function nobodyConnected(room: Room): boolean {
  return !room.isEmpty && room.connectedPlayers().length === 0;
}

/**
 * Every live room, keyed by its normalised code; which room each user is in (one at most); and
 * every room timer, started through the injected clock:
 * - slot hold (per player, lobby): the player is removed as `slot_expired`;
 * - host migration (per room, results): `migrateHost()`;
 * - empty room (per room, any phase, nobody connected): the room is deleted (`empty`);
 * - idle lobby (per room, lobby): the room is deleted (`idle`).
 *
 * After every change the pending timers are made to match the room's state: one per slot at
 * most, a changed condition replaces its timer. Every due time comes from stored times
 * (`disconnectedAt`, `lastActivityAt`, when the room started having nobody connected), never
 * from the moment of evaluation.
 *
 * A firing timer re-checks that its room is still the same live room and that its condition
 * still holds with the same key. It acts only when `clock.now()` has reached the due time; fired
 * early (the system clock's timers run off the event loop's cached time, `now()` reads the wall
 * clock), it re-arms for the remaining time only. Late, it acts once. A wall clock stepped
 * backwards by S delays each pending timer by at most S (the firing looks early and waits out the
 * difference); stepped forwards, pending timers act when they fire and timers armed afterwards
 * fire up to S sooner. No timer is ever lost and none spins at zero delay.
 *
 * A timer body that throws is caught and logged (room code and timer kind only); the room is
 * re-synced and notified, and that same timer is not re-armed until the room next changes, so a
 * persistent fault cannot spin. A room that ends up with no player is deleted at once.
 */
export class RoomManager {
  readonly #clock: Clock;
  readonly #random: RandomSource;
  readonly #catalog: ContentCatalog;
  readonly #logger: Logger;
  readonly #maxRooms: number;
  readonly #rooms = new Map<string, Entry>();
  readonly #byUser = new Map<string, Entry>();
  readonly #listeners: RoomManagerListener[] = [];
  readonly #queue: Notice[] = [];
  #flushing = false;
  #closed = false;

  constructor(deps: {
    clock: Clock;
    random: RandomSource;
    catalog: ContentCatalog;
    logger: Logger;
    /** The most rooms held at once; default `LIMITS.maxRooms`. */
    maxRooms?: number;
  }) {
    this.#clock = deps.clock;
    this.#random = deps.random;
    this.#catalog = deps.catalog;
    this.#logger = deps.logger;
    this.#maxRooms = deps.maxRooms ?? LIMITS.maxRooms;
  }

  addListener(listener: RoomManagerListener): void {
    this.#listeners.push(listener);
  }

  /** Why `create` would refuse this user now, for a caller with work to do before it. */
  createRefusal(userId: string): RoomErrorCode | null {
    if (this.#byUser.has(userId)) return "already_in_room";
    return this.#rooms.size >= this.#maxRooms ? "too_many_rooms" : null;
  }

  /** Why `join` would refuse this user now, in the order `join` checks. */
  joinRefusal(userId: string, code: string): RoomErrorCode | null {
    const entry = this.#entryByCode(code);
    if (!entry) return "room_not_found";
    if (this.#byUser.has(userId)) return "already_in_room";
    return entry.room.refusalFor(userId);
  }

  /**
   * A new lobby with `user` as host, on their first stage not yet won (also when all stages are
   * open to them). `already_in_room` if the user is in a
   * room; `too_many_rooms` when the server holds `maxRooms` rooms; `room_full` (logged) in the
   * practically impossible case that no free code is found.
   */
  create(user: RoomMember): RoomOutcome<Room> {
    // Synchronous, so two creates cannot both pass this check; a closed room has left `#rooms`.
    const refused = this.createRefusal(user.userId);
    if (refused !== null) return fail(refused);
    let code: string;
    try {
      code = generateRoomCode(this.#random, (c) => this.#rooms.has(c));
    } catch (err) {
      if (!(err instanceof RoomCodeExhaustedError)) throw err;
      this.#logger.error("No free room code; room creation refused", {
        liveRooms: this.#rooms.size,
      });
      return fail("room_full");
    }
    const room = new Room({
      code,
      host: user,
      levelId: furthestOpenStage((user.progress ?? NO_PROGRESS).bestStars, false),
      now: this.#clock.now(),
    });
    const entry: Entry = {
      code,
      room,
      live: true,
      timers: new Map(),
      emptySince: null,
      failed: new Set(),
    };
    this.#rooms.set(code, entry);
    this.#byUser.set(user.userId, entry);
    this.#changed(entry);
    return this.#done(ok(room));
  }

  /** `room_not_found` for a malformed or unknown code, then `already_in_room`, then `Room.addPlayer`. */
  join(user: RoomMember, code: string): RoomOutcome<Room> {
    const entry = this.#entryByCode(code);
    if (!entry) return fail("room_not_found");
    if (this.#byUser.has(user.userId)) return fail("already_in_room");
    const added = entry.room.addPlayer(user, this.#clock.now(), this.#catalog.chefIds);
    if (!added.ok) return added;
    this.#byUser.set(user.userId, entry);
    this.#changed(entry);
    return this.#done(ok(entry.room));
  }

  /**
   * Frees the user's slot in any phase (`playerRemoved(…, "left")`). The last player out deletes
   * the room: the returned `room` may then be dead, so use only `room.code` (or check
   * `room.isEmpty`); never call its `toState()`.
   */
  leave(userId: string): RoomOutcome<{ room: Room; slot: number; phaseAtLeave: RoomPhase }> {
    const entry = this.#byUser.get(userId);
    if (!entry) return fail("not_in_room");
    const phaseAtLeave = entry.room.phase;
    const removed = this.#remove(entry, userId, "left");
    if (!removed.ok) return removed;
    return this.#done(ok({ room: entry.room, slot: removed.value.slot, phaseAtLeave }));
  }

  /** The live room with this code (normalised first), if any. */
  get(code: string): Room | undefined {
    return this.#entryByCode(code)?.room;
  }

  findByUser(userId: string): Room | undefined {
    return this.#byUser.get(userId)?.room;
  }

  setReady(userId: string, ready: boolean): RoomOutcome<Room> {
    return this.#act(userId, (room, now) => room.setReady(userId, ready, now));
  }

  setChef(userId: string, chefId: string): RoomOutcome<Room> {
    return this.#act(userId, (room, now) =>
      room.setChef(userId, chefId, (id) => this.#catalog.isChef(id), now),
    );
  }

  setLevel(userId: string, levelId: string): RoomOutcome<Room> {
    return this.#act(userId, (room, now) =>
      room.setLevel(userId, levelId, (id) => this.#catalog.isLevel(id), now),
    );
  }

  /**
   * For a player who is still in a room (this one or another): their progress there takes what
   * became known. A safe no-op without a room.
   */
  mergeProgress(userId: string, known: StageProgress): void {
    const entry = this.#byUser.get(userId);
    if (!entry || !entry.room.mergeProgress(userId, known)) return;
    this.#changed(entry);
    this.#flush();
  }

  /** A saved match: the player's stars on its level. */
  recordStars(userId: string, levelId: string, stars: number): void {
    this.mergeProgress(userId, { bestStars: { [levelId]: stars }, allOpen: false });
  }

  /** lobby → countdown. Disconnected players are removed as `slot_expired`. */
  start(userId: string): RoomOutcome<{ room: Room; matchId: string }> {
    return this.#begin(userId, "start");
  }

  /** results → countdown ("Play again"). Disconnected players are removed as `dropped_after_match`. */
  restart(userId: string): RoomOutcome<{ room: Room; matchId: string }> {
    return this.#begin(userId, "restart");
  }

  /**
   * results → lobby. Disconnected players are removed as `dropped_after_match`. If that was every
   * player, the room is deleted (`roomClosed(…, "empty", [])`) and the result is
   * `{ closed: true, code }`, with no room to misuse; otherwise `{ closed: false, room }`.
   */
  backToLobby(userId: string): RoomOutcome<BackToLobbyResult> {
    const entry = this.#byUser.get(userId);
    if (!entry) return fail("not_in_room");
    const { room } = entry;
    const check = room.checkBackToLobby(userId);
    if (!check.ok) return check;
    const result = room.backToLobby(this.#clock.now());
    this.#dropAll(entry, result.removedUserIds, "dropped_after_match");
    if (result.empty) {
      this.#delete(entry, "empty", []);
      return this.#done(ok<BackToLobbyResult>({ closed: true, code: entry.code }));
    }
    this.#changed(entry);
    return this.#done(ok<BackToLobbyResult>({ closed: false, room }));
  }

  /**
   * countdown → playing, for the match runner. A safe no-op for an unknown code or a room that is
   * not in countdown (deleted, already playing, or moved on), so a late call cannot throw.
   */
  markPlaying(code: string): void {
    const entry = this.#entryByCode(code);
    if (!entry || entry.room.phase !== "countdown") return;
    entry.room.markPlaying();
    this.#changed(entry);
    this.#flush();
  }

  /**
   * playing → results, at the match's end. A safe no-op for an unknown code or a room that is not
   * playing (deleted, or already in results). A host who is disconnected at this point passes the
   * role on `hostMigrationMs` after their disconnect (at once if that is past).
   */
  markResults(code: string): void {
    const entry = this.#entryByCode(code);
    if (!entry || entry.room.phase !== "playing") return;
    entry.room.markResults(this.#clock.now());
    this.#changed(entry);
    this.#flush();
  }

  /**
   * A returning user: if they own a slot, marks them connected (their hold, the host migration
   * and the empty-room timer stop applying), calls `roomChanged` (also when they were already
   * connected, so a rejoining socket gets the state) and returns the room; otherwise `undefined`.
   */
  connect(userId: string): Room | undefined {
    const entry = this.#byUser.get(userId);
    if (!entry || !entry.room.player(userId)) return undefined;
    entry.room.setConnected(userId, true, this.#clock.now());
    this.#changed(entry);
    this.#flush();
    return entry.room;
  }

  /**
   * Marks the user disconnected (nothing if they own no slot or are already away). The slot is
   * held: for `lobbySlotHoldMs` in the lobby, until the match ends in countdown and playing, until
   * restart or back to lobby in results (where a host passes the role on after
   * `hostMigrationMs`). With nobody left connected the room is deleted after `emptyRoomMs`.
   */
  disconnect(userId: string): void {
    const entry = this.#byUser.get(userId);
    if (!entry || entry.room.player(userId)?.connected !== true) return;
    entry.room.setConnected(userId, false, this.#clock.now());
    this.#changed(entry);
    this.#flush();
  }

  /**
   * Shutdown: cancels every timer; afterwards no timer is started and no listener is called
   * (queued notices are dropped). Rooms and the index stay readable and later calls do not throw.
   * Safe to call twice.
   */
  closeAll(): void {
    this.#closed = true;
    this.#queue.length = 0;
    for (const entry of this.#rooms.values()) this.#cancelAll(entry);
  }

  roomCount(): number {
    return this.#rooms.size;
  }

  // ---------------------------------------------------------------- operations

  #entryByCode(code: string): Entry | undefined {
    const normal = normalizeRoomCode(code);
    return normal === null ? undefined : this.#rooms.get(normal);
  }

  /** A lobby action by a member: on success, sync and notify. */
  #act(userId: string, action: (room: Room, now: number) => RoomOutcome<void>): RoomOutcome<Room> {
    const entry = this.#byUser.get(userId);
    if (!entry) return fail("not_in_room");
    const result = action(entry.room, this.#clock.now());
    if (!result.ok) return result;
    this.#changed(entry);
    return this.#done(ok(entry.room));
  }

  #begin(userId: string, kind: "start" | "restart"): RoomOutcome<{ room: Room; matchId: string }> {
    const entry = this.#byUser.get(userId);
    if (!entry) return fail("not_in_room");
    const { room } = entry;
    // Drawn first so the check and the transition below have nothing between them.
    const matchId = this.#random.uuid();
    const check = kind === "start" ? room.checkStart(userId) : room.checkRestart(userId);
    if (!check.ok) return check;
    const { removedUserIds } = room.beginMatch(matchId, this.#clock.now());
    this.#dropAll(entry, removedUserIds, kind === "start" ? "slot_expired" : "dropped_after_match");
    this.#changed(entry);
    return this.#done(ok({ room, matchId }));
  }

  /** Removes one player; deletes the room if it is now empty. */
  #remove(entry: Entry, userId: string, reason: RoomRemovalReason): RoomOutcome<{ slot: number }> {
    const result = entry.room.removePlayer(userId, this.#clock.now());
    if (!result.ok) return result;
    this.#dropAll(entry, [userId], reason);
    if (result.value.empty) this.#delete(entry, "empty", []);
    else this.#changed(entry);
    return ok({ slot: result.value.slot });
  }

  /** Unindexes players the room has already removed, cancels their holds, queues their notices. */
  #dropAll(entry: Entry, userIds: readonly string[], reason: RoomRemovalReason): void {
    for (const userId of userIds) {
      if (this.#byUser.get(userId) === entry) this.#byUser.delete(userId);
      this.#cancel(entry, HOLD + userId);
      this.#queue.push({ kind: "removed", entry, userId, reason });
    }
  }

  /** Deletes a room: unindexes its players, cancels its timers, queues `roomClosed`. */
  #delete(entry: Entry, reason: "idle" | "empty", formerUserIds: readonly string[]): void {
    entry.live = false;
    if (this.#rooms.get(entry.code) === entry) this.#rooms.delete(entry.code);
    for (const p of entry.room.players()) {
      if (this.#byUser.get(p.userId) === entry) this.#byUser.delete(p.userId);
    }
    this.#cancelAll(entry);
    this.#queue.push({ kind: "closed", entry, reason, formerUserIds: [...formerUserIds] });
  }

  /**
   * After a change to the room: keep the stage one the host may play, forget timer failures, sync,
   * queue `roomChanged` (and `levelChanged`).
   */
  #changed(entry: Entry): void {
    const refitted = entry.room.fitLevelToHost();
    entry.failed.clear();
    this.#sync(entry);
    this.#queue.push({ kind: "changed", entry });
    if (refitted) this.#queue.push({ kind: "level", entry });
  }

  #done<T>(value: T): T {
    this.#flush();
    return value;
  }

  // ---------------------------------------------------------------- timers

  /** The timers the room's state calls for, by slot. Reads `entry.emptySince`; changes nothing. */
  #wants(entry: Entry): Map<string, Want> {
    const wants = new Map<string, Want>();
    if (this.#closed || !entry.live) return wants;
    const { room } = entry;
    const idle = idleWant(room);
    if (idle) wants.set("idle", idle);
    const host = hostWant(room);
    if (host) wants.set("host", host);
    if (entry.emptySince !== null && nobodyConnected(room)) {
      const since = entry.emptySince;
      wants.set("empty", { key: `empty@${since}`, dueAt: since + LIMITS.emptyRoomMs });
    }
    for (const p of room.players()) {
      const hold = holdWant(room, p);
      if (hold) wants.set(HOLD + p.userId, hold);
    }
    return wants;
  }

  /** Records when the room started having nobody connected, then makes its timers match `#wants`. */
  #sync(entry: Entry): void {
    if (!entry.live) return;
    entry.emptySince = nobodyConnected(entry.room) ? (entry.emptySince ?? this.#clock.now()) : null;
    const wants = this.#wants(entry);
    for (const [slot, armed] of entry.timers) {
      if (wants.get(slot)?.key !== armed.key) {
        this.#clock.clearTimeout(armed.handle);
        entry.timers.delete(slot);
      }
    }
    for (const [slot, want] of wants) {
      if (entry.timers.has(slot) || entry.failed.has(`${slot}#${want.key}`)) continue;
      // `dueAt` is fixed by stored times, so an early firing re-arms for the remainder only.
      const armed: Armed = {
        ...want,
        handle: this.#clock.setTimeout(
          () => this.#fire(entry, slot, armed),
          Math.max(0, want.dueAt - this.#clock.now()),
        ),
      };
      entry.timers.set(slot, armed);
    }
  }

  #cancel(entry: Entry, slot: string): void {
    const armed = entry.timers.get(slot);
    if (armed) this.#clock.clearTimeout(armed.handle);
    entry.timers.delete(slot);
  }

  #cancelAll(entry: Entry): void {
    for (const armed of entry.timers.values()) this.#clock.clearTimeout(armed.handle);
    entry.timers.clear();
  }

  /**
   * A timer fired. It acts only if it is still its slot's timer, the room is the same live room,
   * the condition holds with the same key, and its due time has come; otherwise the room is
   * re-synced (an early firing re-arms for the remaining time; a changed condition gets its own
   * timer). Every path delivers the queued notices; an exception is contained here.
   */
  #fire(entry: Entry, slot: string, armed: Armed): void {
    if (entry.timers.get(slot) !== armed) return;
    entry.timers.delete(slot);
    try {
      if (this.#applies(entry, armed, this.#wants(entry).get(slot))) this.#run(entry, slot);
      else this.#sync(entry);
    } catch (err) {
      this.#recover(entry, slot, armed, err);
    }
    this.#flush();
  }

  #applies(entry: Entry, armed: Armed, want: Want | undefined): boolean {
    if (this.#closed || !entry.live || this.#rooms.get(entry.code) !== entry) return false;
    return want?.key === armed.key && this.#clock.now() >= armed.dueAt;
  }

  /** What a due timer does. Each action ends its own condition, so nothing re-arms at once. */
  #run(entry: Entry, slot: string): void {
    const ids = (): string[] => entry.room.players().map((p) => p.userId);
    if (slot === "idle") this.#delete(entry, "idle", ids());
    else if (slot === "empty") this.#delete(entry, "empty", ids());
    else if (slot === "host") {
      // `hostWant` and `migrateHost` agree, so this always moves the role; if it ever did not,
      // the timer is not re-armed here (the next change to the room re-evaluates it).
      if (entry.room.migrateHost() !== null) this.#changed(entry);
    } else this.#remove(entry, slot.slice(HOLD.length), "slot_expired");
  }

  /** A timer body threw: log (no user ids), re-sync without this timer, notify the room. */
  #recover(entry: Entry, slot: string, armed: Armed, err: unknown): void {
    this.#logger.error("A room timer failed", {
      room: entry.code,
      timer: slot.startsWith(HOLD) ? "hold" : slot,
      error: err instanceof Error ? err.name : typeof err,
    });
    entry.failed.add(`${slot}#${armed.key}`);
    try {
      this.#sync(entry);
      if (entry.live && !entry.room.isEmpty) this.#queue.push({ kind: "changed", entry });
    } catch {
      // Already logged above; the room is re-evaluated at its next change.
    }
  }

  // ---------------------------------------------------------------- listeners

  /** Delivers queued notices in order. A listener calling back in only adds to the queue. */
  #flush(): void {
    if (this.#flushing) return;
    this.#flushing = true;
    try {
      while (!this.#closed) {
        const notice = this.#queue.shift();
        if (!notice) break;
        this.#deliver(notice);
      }
      if (this.#closed) this.#queue.length = 0;
    } finally {
      this.#flushing = false;
    }
  }

  #deliver(notice: Notice): void {
    for (const listener of [...this.#listeners]) {
      // An earlier listener may have deleted the room or shut the manager down.
      const stale = (notice.kind === "changed" || notice.kind === "level") && !notice.entry.live;
      if (this.#closed || stale) return;
      try {
        if (notice.kind === "changed") listener.roomChanged(notice.entry.room);
        else if (notice.kind === "level") listener.levelChanged?.(notice.entry.room);
        else if (notice.kind === "closed") {
          listener.roomClosed(notice.entry.room, notice.reason, notice.formerUserIds);
        } else listener.playerRemoved(notice.entry.room, notice.userId, notice.reason);
      } catch (err) {
        this.#logger.error("A room listener threw", {
          event: notice.kind,
          room: notice.entry.code,
          err,
        });
      }
    }
  }
}
