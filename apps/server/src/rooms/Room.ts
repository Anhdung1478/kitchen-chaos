import { furthestOpenStage, isStageOpen, openStages } from "@kc/game-content";
import type { RoomPhase, RoomState, SocketErrorCode } from "@kc/shared";
import { LIMITS } from "../config/limits";
import { NO_PROGRESS, type StageProgress } from "./stages";

// The in-memory lobby of one room (network-protocol.md §3): phases, slots, readiness and host
// rules. Pure logic: no sockets, timers or database. Timers live in RoomManager.

/** The socket error codes a room operation can produce. */
export type RoomErrorCode = Exclude<
  SocketErrorCode,
  "unauthorized" | "invalid_payload" | "rate_limited"
>;

/** The result of a room operation that a player's request can make fail. */
export type RoomOutcome<T> = { ok: true; value: T } | { ok: false; code: RoomErrorCode };

/** Who a player is, as the room needs it. */
export interface RoomMember {
  userId: string;
  displayName: string;
  chefId: string;
  /** What the player has won; nothing when left out. Counts while they are the host. */
  progress?: StageProgress;
}

export interface RoomPlayerState extends RoomMember {
  progress: StageProgress;
  slot: 0 | 1 | 2 | 3;
  ready: boolean;
  connected: boolean;
  /** When the player last disconnected; null while connected. */
  disconnectedAt: number | null;
}

type Slot = RoomPlayerState["slot"];

const SLOTS: readonly Slot[] = ([0, 1, 2, 3] as const).filter((s) => s < LIMITS.roomCapacity);

/** A fresh success value each time, so no caller can change another's. */
function ok<T>(value: T): RoomOutcome<T> {
  return { ok: true, value };
}

function fail(code: RoomErrorCode): { ok: false; code: RoomErrorCode } {
  return { ok: false, code };
}

/** Which callers and phases an action accepts. */
interface Rule {
  hostOnly: boolean;
  phase: RoomPhase;
}

/**
 * One room's lobby state machine.
 *
 * - `code` is stored exactly as given; callers key rooms by the shared normalised code
 *   (`normalizeRoomCode`), and only ever create rooms with generated, already-normal codes.
 * - A room whose last player left is dead: `removePlayer` reports `empty: true`, `isEmpty` is
 *   true, and the caller deletes it. `toState()` throws on an empty room.
 * - Host succession, wherever the host passes: the connected player with the LOWEST SLOT, or
 *   the lowest slot if nobody is connected (network-protocol.md §3). Slots are reused, so this
 *   is not "who joined first".
 * - The host's progress decides the stages (milestone-11.md). In the lobby and on the results
 *   screen the owner of the room calls `fitLevelToHost` after every change, so the chosen kitchen
 *   is one the host may play; during a match it stays the match's.
 * - A `check*` call and the transition it guards (`checkStart`/`checkRestart` → `beginMatch`,
 *   `checkBackToLobby` → `backToLobby`) must run in the same synchronous block, so nothing can
 *   change the room in between. `beginMatch` re-checks its precondition and throws if a caller
 *   broke that rule: a server bug must not start an empty or not-ready match.
 */
export class Room {
  readonly code: string;
  #phase: RoomPhase = "lobby";
  #hostUserId: string;
  #levelId: string;
  #matchId: string | null = null;
  #lastActivityAt: number;
  /** Always ordered by slot; a user id appears at most once. */
  #players: RoomPlayerState[];

  constructor(opts: { code: string; host: RoomMember; levelId: string; now: number }) {
    this.code = opts.code;
    this.#levelId = opts.levelId;
    this.#lastActivityAt = opts.now;
    this.#hostUserId = opts.host.userId;
    this.#players = [newPlayer(opts.host, 0)];
  }

  get phase(): RoomPhase {
    return this.#phase;
  }
  get hostUserId(): string {
    return this.#hostUserId;
  }
  get levelId(): string {
    return this.#levelId;
  }
  get matchId(): string | null {
    return this.#matchId;
  }
  get lastActivityAt(): number {
    return this.#lastActivityAt;
  }
  /** True once the last player has left; the room is then dead and must be deleted. */
  get isEmpty(): boolean {
    return this.#players.length === 0;
  }

  /** Copies of every player, ordered by slot. */
  players(): readonly RoomPlayerState[] {
    return this.#players.map((p) => ({ ...p }));
  }

  player(userId: string): RoomPlayerState | undefined {
    const p = this.#find(userId);
    return p && { ...p };
  }

  connectedPlayers(): readonly RoomPlayerState[] {
    return this.#players.filter((p) => p.connected).map((p) => ({ ...p }));
  }

  /** Why `addPlayer` would refuse this user now; null when it would take them. */
  refusalFor(userId: string): RoomErrorCode | null {
    if (this.#find(userId)) return "already_in_room";
    if (this.#phase !== "lobby") return "match_in_progress";
    return this.#freeSlot() === undefined ? "room_full" : null;
  }

  #freeSlot() {
    const taken = new Set(this.#players.map((p) => p.slot));
    return SLOTS.find((s) => !taken.has(s));
  }

  /**
   * Precedence: already_in_room, match_in_progress, room_full. Takes the lowest free slot.
   * If another member already wears the joiner's chef look, the joiner gets the first look of
   * `chefOrder` that nobody wears (for this room only; the saved profile is untouched). When
   * every look is taken, or `chefOrder` is empty, the joiner keeps their own.
   */
  addPlayer(
    member: RoomMember,
    now: number,
    chefOrder: readonly string[] = [],
  ): RoomOutcome<RoomPlayerState> {
    const refused = this.refusalFor(member.userId);
    if (refused !== null) return fail(refused);
    const slot = this.#freeSlot();
    if (slot === undefined) return fail("room_full");
    const worn = new Set(this.#players.map((p) => p.chefId));
    const chefId = worn.has(member.chefId)
      ? (chefOrder.find((id) => !worn.has(id)) ?? member.chefId)
      : member.chefId;
    const player = newPlayer({ ...member, chefId }, slot);
    if (this.#players.length === 0) this.#hostUserId = player.userId;
    this.#players = [...this.#players, player].sort((a, b) => a.slot - b.slot);
    this.#lastActivityAt = now;
    return ok({ ...player });
  }

  /** Any phase. If the host leaves, the host passes at once (see the class comment). */
  removePlayer(
    userId: string,
    now: number,
  ): RoomOutcome<{ slot: number; newHostUserId: string | null; empty: boolean }> {
    const leaver = this.#find(userId);
    if (!leaver) return fail("not_in_room");
    this.#players = this.#players.filter((p) => p !== leaver);
    let newHostUserId: string | null = null;
    if (userId === this.#hostUserId && this.#players.length > 0) {
      newHostUserId = this.#nextHost();
      this.#hostUserId = newHostUserId;
    }
    this.#lastActivityAt = now;
    return ok({ slot: leaver.slot, newHostUserId, empty: this.#players.length === 0 });
  }

  setReady(userId: string, ready: boolean, now: number): RoomOutcome<void> {
    const player = this.#guard(userId, { hostOnly: false, phase: "lobby" });
    if (typeof player === "string") return fail(player);
    player.ready = ready;
    this.#lastActivityAt = now;
    return ok(undefined);
  }

  /** Keeps ready flags. Several players may pick the same chef. */
  setChef(
    userId: string,
    chefId: string,
    isChef: (id: string) => boolean,
    now: number,
  ): RoomOutcome<void> {
    const player = this.#guard(userId, { hostOnly: false, phase: "lobby" });
    if (typeof player === "string") return fail(player);
    if (!isChef(chefId)) return fail("invalid_chef");
    player.chefId = chefId;
    this.#lastActivityAt = now;
    return ok(undefined);
  }

  /**
   * Clears every player's ready flag. `invalid_level` for a level the server does not offer, then
   * `level_locked` for a stage the host has not opened.
   */
  setLevel(
    userId: string,
    levelId: string,
    isLevel: (id: string) => boolean,
    now: number,
  ): RoomOutcome<void> {
    const player = this.#guard(userId, { hostOnly: true, phase: "lobby" });
    if (typeof player === "string") return fail(player);
    if (!isLevel(levelId)) return fail("invalid_level");
    if (!isOpenFor(player, levelId)) return fail("level_locked");
    this.#levelId = levelId;
    for (const p of this.#players) p.ready = false;
    this.#lastActivityAt = now;
    return ok(undefined);
  }

  /**
   * In the lobby and on the results screen: a chosen stage that the host has not opened (the host
   * changed) becomes their furthest open one, and everyone's ready flag is cleared, as for a
   * chosen one. Returns whether it changed. Nothing in other phases or for an empty room.
   */
  fitLevelToHost(): boolean {
    if (this.#phase !== "lobby" && this.#phase !== "results") return false;
    const host = this.#find(this.#hostUserId);
    if (!host || isOpenFor(host, this.#levelId)) return false;
    this.#levelId = furthestOpenStage(host.progress.bestStars, host.progress.allOpen);
    for (const p of this.#players) p.ready = false;
    return true;
  }

  /**
   * What became known about a player's progress (a saved match, a later read): the best stars per
   * level by maximum, never lowered, and all stages open if either says so. Returns whether the
   * room's state changed, which is when the player is the host and a stage opened for them.
   */
  mergeProgress(userId: string, known: StageProgress): boolean {
    const player = this.#find(userId);
    if (!player) return false;
    const before = openCount(player);
    const bestStars = { ...player.progress.bestStars };
    for (const [levelId, stars] of Object.entries(known.bestStars)) {
      bestStars[levelId] = Math.max(bestStars[levelId] ?? 0, stars);
    }
    player.progress = { bestStars, allOpen: player.progress.allOpen || known.allOpen };
    return userId === this.#hostUserId && openCount(player) !== before;
  }

  /**
   * Whether the host may start: every connected player is ready, or the host is the only player
   * holding a slot and so has nobody to wait for. With two or more connected, disconnected
   * players are ignored (`beginMatch` removes them); a host left alone by them must wait until
   * they are back or their slots are free, so that a guest who is reloading is not thrown out.
   * On success, call `beginMatch` in the same synchronous block.
   */
  checkStart(userId: string): RoomOutcome<void> {
    const player = this.#guard(userId, { hostOnly: true, phase: "lobby" });
    if (typeof player === "string") return fail(player);
    const problem = this.#matchStartProblem();
    return problem === null ? ok(undefined) : fail(problem);
  }

  /**
   * lobby or results → countdown, in the same synchronous block as a successful `checkStart`
   * or `checkRestart`. Removes every disconnected player (they are not in the match), clears
   * ready flags (readiness only means something in the lobby) and sets the match id.
   * `newHostUserId` is the new host if a removed player was host, else null. The room is never
   * left empty: at least `minPlayersToStart` players are connected.
   * Throws, changing nothing, in another phase or when the start condition does not hold.
   */
  beginMatch(
    matchId: string,
    now: number,
  ): { removedUserIds: string[]; newHostUserId: string | null } {
    this.#expectPhase("beginMatch", "lobby", "results");
    const problem = this.#matchStartProblem();
    if (problem !== null) {
      throw new Error(`Room ${this.code}: beginMatch in ${this.#phase} refused (${problem}).`);
    }
    const { removedUserIds, newHostUserId } = this.#removeDisconnected();
    for (const p of this.#players) p.ready = false;
    this.#matchId = matchId;
    this.#phase = "countdown";
    this.#lastActivityAt = now;
    return { removedUserIds, newHostUserId };
  }

  /** countdown → playing. Throws if called in another phase. */
  markPlaying(): void {
    this.#expectPhase("markPlaying", "countdown");
    this.#phase = "playing";
  }

  /** playing → results. Throws if called in another phase. */
  markResults(now: number): void {
    this.#expectPhase("markResults", "playing");
    this.#phase = "results";
    this.#lastActivityAt = now;
  }

  /**
   * "Play again": host only, results only, with the player rules of `checkStart` but the ready
   * flags. On success, call `beginMatch` in the same synchronous block.
   */
  checkRestart(userId: string): RoomOutcome<void> {
    const player = this.#guard(userId, { hostOnly: true, phase: "results" });
    if (typeof player === "string") return fail(player);
    const problem = this.#matchStartProblem();
    return problem === null ? ok(undefined) : fail(problem);
  }

  /**
   * "Back to lobby": host only, results only. On success, call `backToLobby` in the same
   * synchronous block.
   */
  checkBackToLobby(userId: string): RoomOutcome<void> {
    const player = this.#guard(userId, { hostOnly: true, phase: "results" });
    if (typeof player === "string") return fail(player);
    return ok(undefined);
  }

  /**
   * results → lobby, in the same synchronous block as a successful `checkBackToLobby`. Removes
   * every disconnected player, clears ready flags and the match id. Throws if called in
   * another phase.
   * - `newHostUserId`: the new host if a removed player was host, else null (also null when the
   *   room ends empty).
   * - `empty`: true when every player was disconnected, so every player was removed. The room
   *   is then dead, like after `removePlayer` reports `empty`: do not call `toState()` (it
   *   throws); delete the room.
   */
  backToLobby(now: number): {
    removedUserIds: string[];
    newHostUserId: string | null;
    empty: boolean;
  } {
    this.#expectPhase("backToLobby", "results");
    const { removedUserIds, newHostUserId } = this.#removeDisconnected();
    for (const p of this.#players) p.ready = false;
    this.#matchId = null;
    this.#phase = "lobby";
    this.#lastActivityAt = now;
    return { removedUserIds, newHostUserId, empty: this.#players.length === 0 };
  }

  /**
   * Records a connect or disconnect; `disconnectedAt` is when the player went away. Repeating
   * the current state, or naming a non-member, changes nothing (a second disconnect keeps the
   * first `disconnectedAt`). No phase, slot or host change: a disconnected host keeps the role
   * until `migrateHost` or a removal passes it on.
   */
  setConnected(userId: string, connected: boolean, now: number): void {
    const player = this.#find(userId);
    if (!player || player.connected === connected) return;
    player.connected = connected;
    player.disconnectedAt = connected ? null : now;
    this.#lastActivityAt = now;
  }

  /**
   * Passes the host role on from a disconnected host, for RoomManager's host-migration timer.
   * Returns the new host's id when the role moved, or null when nothing changed: the host is
   * connected, the phase is countdown or playing (the host has no powers during a match), or
   * no connected player exists. The new host is the connected player with the lowest slot.
   */
  migrateHost(): string | null {
    if (this.#phase === "countdown" || this.#phase === "playing") return null;
    const host = this.#find(this.#hostUserId);
    if (host?.connected) return null;
    const next = this.#players.find((p) => p.connected);
    if (!next) return null;
    this.#hostUserId = next.userId;
    return next.userId;
  }

  /** The room as the clients see it. Throws on an empty (dead) room. */
  toState(): RoomState {
    const host = this.#find(this.#hostUserId);
    if (!host) throw new Error(`Room ${this.code}: room is empty.`);
    return {
      code: this.code,
      phase: this.#phase,
      hostUserId: this.#hostUserId,
      levelId: this.#levelId,
      openStages: openStages(host.progress.bestStars, host.progress.allOpen),
      players: this.#players.map((p) => ({
        userId: p.userId,
        slot: p.slot,
        displayName: p.displayName,
        chefId: p.chefId,
        ready: p.ready,
        connected: p.connected,
      })),
      matchId: this.#matchId,
    };
  }

  #find(userId: string): RoomPlayerState | undefined {
    return this.#players.find((p) => p.userId === userId);
  }

  /** The shared precedence: not_in_room, then not_host (host-only actions), then wrong_phase. */
  #guard(userId: string, rule: Rule): RoomPlayerState | RoomErrorCode {
    const player = this.#find(userId);
    if (!player) return "not_in_room";
    if (rule.hostOnly && userId !== this.#hostUserId) return "not_host";
    if (this.#phase !== rule.phase) return "wrong_phase";
    return player;
  }

  /**
   * Why a match cannot start now, or null. `not_enough_players`: nobody is connected, or one
   * player is while others still hold their slots. `players_not_ready` (in the lobby only): a
   * connected player is not ready, unless that player is the only one in the room.
   * `level_locked`: the host has not opened the chosen stage.
   */
  #matchStartProblem(): "not_enough_players" | "players_not_ready" | "level_locked" | null {
    const connected = this.#players.filter((p) => p.connected);
    if (connected.length < LIMITS.minPlayersToStart) return "not_enough_players";
    const alone = this.#players.length === 1;
    if (connected.length === 1 && !alone) return "not_enough_players";
    if (this.#phase === "lobby" && !alone && connected.some((p) => !p.ready)) {
      return "players_not_ready";
    }
    const host = this.#find(this.#hostUserId);
    if (host && !isOpenFor(host, this.#levelId)) return "level_locked";
    return null;
  }

  /** The connected player with the lowest slot, else the lowest slot. Needs a player. */
  #nextHost(): string {
    const next = this.#players.find((p) => p.connected) ?? this.#players[0];
    if (!next) throw new Error(`Room ${this.code} has no player to make host.`);
    return next.userId;
  }

  /**
   * Removes disconnected players, passing the host on if it was one of them. `newHostUserId` is
   * the new host, or null when the host did not change (or nobody is left).
   */
  #removeDisconnected(): { removedUserIds: string[]; newHostUserId: string | null } {
    const removedUserIds = this.#players.filter((p) => !p.connected).map((p) => p.userId);
    let newHostUserId: string | null = null;
    if (removedUserIds.length === 0) return { removedUserIds, newHostUserId };
    this.#players = this.#players.filter((p) => p.connected);
    if (this.#players.length > 0 && removedUserIds.includes(this.#hostUserId)) {
      newHostUserId = this.#nextHost();
      this.#hostUserId = newHostUserId;
    }
    return { removedUserIds, newHostUserId };
  }

  #expectPhase(action: string, ...phases: RoomPhase[]): void {
    if (!phases.includes(this.#phase)) {
      throw new Error(`Room ${this.code}: ${action} is not allowed in phase ${this.#phase}.`);
    }
  }
}

/** A level outside the campaign (the test kitchen) is never locked. */
function isOpenFor(player: RoomPlayerState, levelId: string): boolean {
  return isStageOpen(levelId, player.progress.bestStars, player.progress.allOpen);
}

function openCount(player: RoomPlayerState): number {
  return openStages(player.progress.bestStars, player.progress.allOpen).length;
}

function newPlayer(member: RoomMember, slot: Slot): RoomPlayerState {
  return {
    userId: member.userId,
    displayName: member.displayName,
    chefId: member.chefId,
    progress: member.progress ?? NO_PROGRESS,
    slot,
    ready: false,
    connected: true,
    disconnectedAt: null,
  };
}
