import type { RoomPhase, RoomState, SocketErrorCode } from "@kc/shared";
import { LIMITS } from "../config/limits";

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
}

export interface RoomPlayerState extends RoomMember {
  slot: 0 | 1 | 2 | 3;
  ready: boolean;
  connected: boolean;
  /** When the player last disconnected; null while connected. */
  disconnectedAt: number | null;
}

type Slot = RoomPlayerState["slot"];

const SLOTS: readonly Slot[] = ([0, 1, 2, 3] as const).filter((s) => s < LIMITS.roomCapacity);
const OK: RoomOutcome<void> = { ok: true, value: undefined };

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

  /** Precedence: already_in_room, match_in_progress, room_full. Takes the lowest free slot. */
  addPlayer(member: RoomMember, now: number): RoomOutcome<RoomPlayerState> {
    if (this.#find(member.userId)) return fail("already_in_room");
    if (this.#phase !== "lobby") return fail("match_in_progress");
    const taken = new Set(this.#players.map((p) => p.slot));
    const slot = SLOTS.find((s) => !taken.has(s));
    if (slot === undefined) return fail("room_full");
    const player = newPlayer(member, slot);
    if (this.#players.length === 0) this.#hostUserId = player.userId;
    this.#players = [...this.#players, player].sort((a, b) => a.slot - b.slot);
    this.#lastActivityAt = now;
    return ok({ ...player });
  }

  /** Any phase. If the host leaves, the host passes at once (see `#nextHost`). */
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
    return OK;
  }

  /** Keeps ready flags. */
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
    return OK;
  }

  /** Clears every player's ready flag. */
  setLevel(
    userId: string,
    levelId: string,
    isLevel: (id: string) => boolean,
    now: number,
  ): RoomOutcome<void> {
    const player = this.#guard(userId, { hostOnly: true, phase: "lobby" });
    if (typeof player === "string") return fail(player);
    if (!isLevel(levelId)) return fail("invalid_level");
    this.#levelId = levelId;
    for (const p of this.#players) p.ready = false;
    this.#lastActivityAt = now;
    return OK;
  }

  /** Whether the host may start: enough connected players, all of them ready. */
  checkStart(userId: string): RoomOutcome<void> {
    const player = this.#guard(userId, { hostOnly: true, phase: "lobby" });
    if (typeof player === "string") return fail(player);
    const connected = this.#players.filter((p) => p.connected);
    if (connected.length < LIMITS.minPlayersToStart) return fail("not_enough_players");
    if (connected.some((p) => !p.ready)) return fail("players_not_ready");
    return OK;
  }

  /**
   * lobby or results → countdown, after `checkStart` or `checkRestart` succeeded. Removes every
   * disconnected player (they are not in the match), clears ready flags (readiness only means
   * something in the lobby) and sets the match id. Throws if called in another phase.
   */
  beginMatch(matchId: string, now: number): { removedUserIds: string[] } {
    this.#expectPhase("beginMatch", "lobby", "results");
    const removedUserIds = this.#removeDisconnected();
    for (const p of this.#players) p.ready = false;
    this.#matchId = matchId;
    this.#phase = "countdown";
    this.#lastActivityAt = now;
    return { removedUserIds };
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

  /** "Play again": host only, results only, enough connected players. */
  checkRestart(userId: string): RoomOutcome<void> {
    const player = this.#guard(userId, { hostOnly: true, phase: "results" });
    if (typeof player === "string") return fail(player);
    const connected = this.#players.filter((p) => p.connected).length;
    if (connected < LIMITS.minPlayersToStart) return fail("not_enough_players");
    return OK;
  }

  /** "Back to lobby": host only, results only. */
  checkBackToLobby(userId: string): RoomOutcome<void> {
    const player = this.#guard(userId, { hostOnly: true, phase: "results" });
    if (typeof player === "string") return fail(player);
    return OK;
  }

  /**
   * results → lobby, after `checkBackToLobby` succeeded. Removes every disconnected player,
   * clears ready flags and the match id. Throws if called in another phase.
   */
  backToLobby(now: number): { removedUserIds: string[] } {
    this.#expectPhase("backToLobby", "results");
    const removedUserIds = this.#removeDisconnected();
    for (const p of this.#players) p.ready = false;
    this.#matchId = null;
    this.#phase = "lobby";
    this.#lastActivityAt = now;
    return { removedUserIds };
  }

  /**
   * Records a connect or disconnect; `disconnectedAt` is when the player went away. Repeating
   * the current state, or naming a non-member, changes nothing. No phase or slot change.
   */
  setConnected(userId: string, connected: boolean, now: number): void {
    const player = this.#find(userId);
    if (!player || player.connected === connected) return;
    player.connected = connected;
    player.disconnectedAt = connected ? null : now;
    this.#lastActivityAt = now;
  }

  /** Makes the connected player with the lowest slot host; null (host unchanged) if none. */
  migrateHost(): string | null {
    const next = this.#players.find((p) => p.connected);
    if (!next) return null;
    this.#hostUserId = next.userId;
    return next.userId;
  }

  toState(): RoomState {
    return {
      code: this.code,
      phase: this.#phase,
      hostUserId: this.#hostUserId,
      levelId: this.#levelId,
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

  /** The connected player with the lowest slot, else the lowest slot. Needs a player. */
  #nextHost(): string {
    const next = this.#players.find((p) => p.connected) ?? this.#players[0];
    if (!next) throw new Error(`Room ${this.code} has no player to make host.`);
    return next.userId;
  }

  /** Removes disconnected players, passing the host on if it was one of them. */
  #removeDisconnected(): string[] {
    const removed = this.#players.filter((p) => !p.connected).map((p) => p.userId);
    if (removed.length === 0) return removed;
    this.#players = this.#players.filter((p) => p.connected);
    if (this.#players.length > 0 && removed.includes(this.#hostUserId)) {
      this.#hostUserId = this.#nextHost();
    }
    return removed;
  }

  #expectPhase(action: string, ...phases: RoomPhase[]): void {
    if (!phases.includes(this.#phase)) {
      throw new Error(`Room ${this.code}: ${action} is not allowed in phase ${this.#phase}.`);
    }
  }
}

function newPlayer(member: RoomMember, slot: Slot): RoomPlayerState {
  return {
    userId: member.userId,
    displayName: member.displayName,
    chefId: member.chefId,
    slot,
    ready: false,
    connected: true,
    disconnectedAt: null,
  };
}
