import type { RoomPhase } from "@kc/shared";
import { LIMITS } from "../config/limits";
import type { ContentCatalog } from "../content/catalog";
import type { Clock, TimerHandle } from "../time/clock";
import type { Logger } from "../util/logger";
import type { RandomSource } from "../util/random";
import { generateRoomCode, normalizeRoomCode, RoomCodeExhaustedError } from "./codes";
import { Room, type RoomErrorCode, type RoomMember, type RoomOutcome } from "./Room";

// The registry of live rooms, the one-room-per-user index and every room timer
// (network-protocol.md §3 "Lifecycle rules"). Pure: no sockets or database.

/** Why a player left a room without leaving it themselves (or `left` when they did). */
export type RoomRemovalReason = "left" | "slot_expired" | "dropped_after_match";

/**
 * Hears about room changes. Calls arrive after the manager's own state is final (index updated,
 * timers set), in the order the changes happened, so a listener may read or call back into the
 * manager. A listener that throws is logged; the other listeners still run.
 */
export interface RoomManagerListener {
  /** The room changed; it is live (never called for a deleted room). */
  roomChanged(room: Room): void;
  /** The room was deleted. `formerUserIds` are the players it still had (already unindexed). */
  roomClosed(room: Room, reason: "idle" | "empty", formerUserIds: readonly string[]): void;
  /** A player lost their slot; they are no longer in the room or the index. */
  playerRemoved(room: Room, userId: string, reason: RoomRemovalReason): void;
}

/** A timer the state calls for: `key` names the condition, `dueAt` is when it fires. */
interface Want {
  key: string;
  dueAt: number;
}

interface Armed extends Want {
  handle: TimerHandle;
}

/** A live (or just deleted) room and its timers. At most one timer of each kind. */
interface Entry {
  readonly code: string;
  readonly room: Room;
  live: boolean;
  idle: Armed | null;
  empty: Armed | null;
  host: Armed | null;
  /** Slot-hold timers by user id. */
  readonly holds: Map<string, Armed>;
}

type Notice =
  | { kind: "changed"; entry: Entry }
  | { kind: "closed"; entry: Entry; reason: "idle" | "empty"; formerUserIds: readonly string[] }
  | { kind: "removed"; entry: Entry; userId: string; reason: RoomRemovalReason };

function ok<T>(value: T): RoomOutcome<T> {
  return { ok: true, value };
}

function fail(code: RoomErrorCode): { ok: false; code: RoomErrorCode } {
  return { ok: false, code };
}

// Each timer kind is a function of the room's state: whether it should be pending and when it
// fires. `#sync` makes the pending timers match; each firing re-checks its own condition.

/** A lobby closes `idleLobbyMs` after its last activity. */
function idleWant(room: Room): Want | null {
  if (room.phase !== "lobby") return null;
  return { key: `idle@${room.lastActivityAt}`, dueAt: room.lastActivityAt + LIMITS.idleLobbyMs };
}

/** A player disconnected in the lobby loses the slot `lobbySlotHoldMs` after the disconnect. */
function holdWant(room: Room, userId: string): Want | null {
  if (room.phase !== "lobby") return null;
  const at = room.player(userId)?.disconnectedAt ?? null;
  if (at === null) return null;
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

/** A room with players but nobody connected is deleted `emptyRoomMs` after that began. */
function emptyWant(room: Room, now: number): Want | null {
  if (room.isEmpty || room.connectedPlayers().length > 0) return null;
  return { key: "empty", dueAt: now + LIMITS.emptyRoomMs };
}

/**
 * Every live room, keyed by its normalised code; which room each user is in (one at most); and
 * every room timer, started through the injected clock:
 * - slot hold (per player, lobby): the player is removed as `slot_expired`;
 * - host migration (per room, results): `migrateHost()`;
 * - empty room (per room, any phase, nobody connected): the room is deleted (`empty`);
 * - idle lobby (per room, lobby): the room is deleted (`idle`).
 * After every change the pending timers are made to match the room's state (one of each kind at
 * most; a changed condition replaces its timer). A firing timer re-checks that its room is
 * still the same live room and that its condition still holds and is due; otherwise it does
 * nothing. A room that ends up with no player is deleted at once.
 */
export class RoomManager {
  readonly #clock: Clock;
  readonly #random: RandomSource;
  readonly #catalog: ContentCatalog;
  readonly #logger: Logger;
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
  }) {
    this.#clock = deps.clock;
    this.#random = deps.random;
    this.#catalog = deps.catalog;
    this.#logger = deps.logger;
  }

  addListener(listener: RoomManagerListener): void {
    this.#listeners.push(listener);
  }

  /**
   * A new lobby on the default level with `user` as host. `already_in_room` if the user is in a
   * room; `room_full` (logged) in the practically impossible case that no free code is found.
   */
  create(user: RoomMember): RoomOutcome<Room> {
    if (this.#byUser.has(user.userId)) return fail("already_in_room");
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
      levelId: this.#catalog.defaultLevelId,
      now: this.#clock.now(),
    });
    const entry: Entry = {
      code,
      room,
      live: true,
      idle: null,
      empty: null,
      host: null,
      holds: new Map(),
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
    const added = entry.room.addPlayer(user, this.#clock.now());
    if (!added.ok) return added;
    this.#byUser.set(user.userId, entry);
    this.#changed(entry);
    return this.#done(ok(entry.room));
  }

  /** Frees the user's slot in any phase (`playerRemoved(…, "left")`); the last player out deletes the room. */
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
   * player, the room is deleted (`roomClosed(…, "empty", [])`) and the returned room is dead
   * (`isEmpty`): do not call its `toState()`.
   */
  backToLobby(userId: string): RoomOutcome<Room> {
    const entry = this.#byUser.get(userId);
    if (!entry) return fail("not_in_room");
    const { room } = entry;
    const check = room.checkBackToLobby(userId);
    if (!check.ok) return check;
    const result = room.backToLobby(this.#clock.now());
    this.#dropAll(entry, result.removedUserIds, "dropped_after_match");
    if (result.empty) this.#delete(entry, "empty", []);
    else this.#changed(entry);
    return this.#done(ok(room));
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
   * and the empty-room timer stop applying) and returns the room; otherwise `undefined`.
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

  /** Shutdown: cancels every timer and starts none afterwards. Safe to call twice. */
  closeAll(): void {
    this.#closed = true;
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

  /** Unindexes players the room has already removed and queues their notices. */
  #dropAll(entry: Entry, userIds: readonly string[], reason: RoomRemovalReason): void {
    for (const userId of userIds) {
      if (this.#byUser.get(userId) === entry) this.#byUser.delete(userId);
      const hold = entry.holds.get(userId);
      if (hold) this.#clock.clearTimeout(hold.handle);
      entry.holds.delete(userId);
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

  #changed(entry: Entry): void {
    this.#sync(entry);
    this.#queue.push({ kind: "changed", entry });
  }

  #done<T>(value: T): T {
    this.#flush();
    return value;
  }

  // ---------------------------------------------------------------- timers

  /** Makes the room's pending timers match its state. */
  #sync(entry: Entry): void {
    if (!entry.live) return;
    const { room } = entry;
    const on = !this.#closed;
    entry.idle = this.#keep(entry.idle, on ? idleWant(room) : null, (a) =>
      this.#fireIdle(entry, a),
    );
    entry.host = this.#keep(entry.host, on ? hostWant(room) : null, (a) =>
      this.#fireHost(entry, a),
    );
    entry.empty = this.#keep(entry.empty, on ? emptyWant(room, this.#clock.now()) : null, (a) =>
      this.#fireEmpty(entry, a),
    );
    const userIds = new Set(room.players().map((p) => p.userId));
    for (const [userId, armed] of entry.holds) {
      if (!userIds.has(userId)) {
        this.#clock.clearTimeout(armed.handle);
        entry.holds.delete(userId);
      }
    }
    for (const userId of userIds) {
      const want = on ? holdWant(room, userId) : null;
      const next = this.#keep(entry.holds.get(userId) ?? null, want, (a) =>
        this.#fireHold(entry, userId, a),
      );
      if (next) entry.holds.set(userId, next);
      else entry.holds.delete(userId);
    }
  }

  /** Keeps a timer whose condition is unchanged, replaces one whose condition changed. */
  #keep(current: Armed | null, want: Want | null, fire: (armed: Armed) => void): Armed | null {
    if (current && want && current.key === want.key) return current;
    if (current) this.#clock.clearTimeout(current.handle);
    if (!want) return null;
    const armed: Armed = {
      ...want,
      handle: this.#clock.setTimeout(
        () => fire(armed),
        Math.max(0, want.dueAt - this.#clock.now()),
      ),
    };
    return armed;
  }

  #cancelAll(entry: Entry): void {
    for (const armed of [entry.idle, entry.empty, entry.host, ...entry.holds.values()]) {
      if (armed) this.#clock.clearTimeout(armed.handle);
    }
    entry.idle = null;
    entry.empty = null;
    entry.host = null;
    entry.holds.clear();
  }

  /**
   * The firing timer still belongs to this same live room and its condition is due. When it does
   * not, the caller re-syncs: that re-arms only a changed condition or one not yet due, never the
   * same due condition, so a stale timer cannot loop.
   */
  #applies(entry: Entry, armed: Armed, want: Want | null): boolean {
    if (this.#closed || !entry.live || this.#rooms.get(entry.code) !== entry) return false;
    return want !== null && want.key === armed.key && this.#clock.now() >= armed.dueAt;
  }

  #fireIdle(entry: Entry, armed: Armed): void {
    if (entry.idle !== armed) return;
    entry.idle = null;
    if (this.#applies(entry, armed, idleWant(entry.room))) {
      this.#delete(
        entry,
        "idle",
        entry.room.players().map((p) => p.userId),
      );
    } else {
      this.#sync(entry);
    }
    this.#flush();
  }

  #fireEmpty(entry: Entry, armed: Armed): void {
    if (entry.empty !== armed) return;
    entry.empty = null;
    if (this.#applies(entry, armed, emptyWant(entry.room, this.#clock.now()))) {
      this.#delete(
        entry,
        "empty",
        entry.room.players().map((p) => p.userId),
      );
    } else {
      this.#sync(entry);
    }
    this.#flush();
  }

  #fireHold(entry: Entry, userId: string, armed: Armed): void {
    if (entry.holds.get(userId) !== armed) return;
    entry.holds.delete(userId);
    if (this.#applies(entry, armed, holdWant(entry.room, userId))) {
      this.#remove(entry, userId, "slot_expired");
    } else {
      this.#sync(entry);
    }
    this.#flush();
  }

  #fireHost(entry: Entry, armed: Armed): void {
    if (entry.host !== armed) return;
    entry.host = null;
    if (!this.#applies(entry, armed, hostWant(entry.room))) {
      this.#sync(entry);
    } else if (entry.room.migrateHost() !== null) {
      this.#changed(entry);
    }
    // A due migration that changed nothing is not re-armed here (that could spin on a 0 ms
    // timer); the next change to the room re-evaluates it. `hostWant` and `migrateHost` agree,
    // so this does not happen.
    this.#flush();
  }

  // ---------------------------------------------------------------- listeners

  /** Delivers queued notices in order. A listener calling back in only adds to the queue. */
  #flush(): void {
    if (this.#flushing) return;
    this.#flushing = true;
    try {
      for (let notice = this.#queue.shift(); notice; notice = this.#queue.shift()) {
        this.#deliver(notice);
      }
    } finally {
      this.#flushing = false;
    }
  }

  #deliver(notice: Notice): void {
    for (const listener of [...this.#listeners]) {
      // An earlier listener may have deleted the room: never report a dead room as changed.
      if (notice.kind === "changed" && !notice.entry.live) return;
      try {
        if (notice.kind === "changed") listener.roomChanged(notice.entry.room);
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
