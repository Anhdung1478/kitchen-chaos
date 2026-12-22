import type { RoomState, Snapshot } from "@kc/shared";
import type { z } from "zod";
import type { ProgressService } from "../persistence/progressService";
import type { ProfileService } from "../profile/profileService";
import type { Room, RoomMember } from "../rooms/Room";
import type { RoomManager, RoomManagerListener } from "../rooms/RoomManager";
import type { Logger } from "../util/logger";
import type { ConnectionRegistry } from "./connections";
import { onLobbyRequest, roomChannel, type HandlerResult } from "./handle";
import { clientPayloadSchemas, type LobbyEvent } from "./schemas";
import type { SocketGuard } from "./socketGuard";
import type { KcServer, KcSocket } from "./types";

/** What starts a match, what a resyncing player is sent, and what removes a leaver's chef. */
export interface MatchLauncher {
  /** The room just entered its countdown; start the match for `room.toState().matchId`. */
  launch(room: Room): void;
  keyframeFor(userId: string): Snapshot | undefined;
  /** `room:leave` during the countdown or play, while the user is still in the room. */
  playerLeft(userId: string, slot: number): void;
}

export const noMatchLauncher: MatchLauncher = {
  launch() {
    // no match runtime yet
  },
  keyframeFor() {
    return undefined;
  },
  playerLeft() {
    // no match runtime yet
  },
};

export interface RoomHandlerDeps {
  rooms: RoomManager;
  profiles: ProfileService;
  progress: Pick<ProgressService, "load" | "unknown">;
  guard: SocketGuard;
  logger: Logger;
  launcher: MatchLauncher;
}

function memberOf(socket: KcSocket): RoomMember {
  const { userId, displayName, chefId } = socket.data.user;
  return { userId, displayName, chefId };
}

/** Wires the ten `room:*` requests of one authenticated socket to the room manager. */
export function registerRoomHandlers(socket: KcSocket, deps: RoomHandlerDeps): void {
  const { rooms, profiles, progress, guard, logger, launcher } = deps;
  const { userId } = socket.data.user;
  function on<K extends LobbyEvent>(
    event: K,
    handler: (
      payload: z.output<(typeof clientPayloadSchemas)[K]>,
    ) => Promise<HandlerResult> | HandlerResult,
  ): void {
    onLobbyRequest(socket, guard, logger, event, handler);
  }
  const OK: HandlerResult = {};
  /**
   * The player with their progress, read as they enter a room. Null when the socket went away
   * meanwhile: it must not take a slot nobody would free. A read that fails locks the stages
   * instead of keeping the player out.
   */
  async function enteringMember(): Promise<RoomMember | null> {
    let loaded = progress.unknown;
    try {
      loaded = await progress.load(userId);
    } catch (error) {
      logger.error("reading a player's progress failed", {
        userId,
        error: error instanceof Error ? error.message : typeof error,
      });
    }
    return socket.connected ? { ...memberOf(socket), progress: loaded } : null;
  }
  const GONE: HandlerResult = { ok: false, code: "not_in_room" };
  /** The room is in countdown and everyone has the state: a failing launcher is logged, not fatal. */
  function launchMatch(room: Room): void {
    try {
      launcher.launch(room);
    } catch (error) {
      logger.error("launching the match failed", {
        userId,
        errorClass: error instanceof Error ? error.constructor.name : typeof error,
      });
    }
  }

  on("room:create", async () => {
    const member = await enteringMember();
    if (member === null) return GONE;
    const created = rooms.create(member);
    if (!created.ok) return { ok: false, code: created.code };
    void socket.join(roomChannel(created.value.code));
    return { room: created.value.toState() };
  });

  on("room:join", async ({ code }) => {
    const member = await enteringMember();
    if (member === null) return GONE;
    const joined = rooms.join(member, code);
    if (!joined.ok) return { ok: false, code: joined.code };
    void socket.join(roomChannel(joined.value.code));
    return { room: joined.value.toState() };
  });

  on("room:leave", () => {
    // In a match the chef is removed first, while the user still owns the slot; the player stays
    // in the match's result and cannot rejoin. Nothing between this and `leave` can change the room.
    const room = rooms.findByUser(userId);
    const slot = room?.player(userId)?.slot;
    if (slot !== undefined && (room?.phase === "countdown" || room?.phase === "playing")) {
      launcher.playerLeft(userId, slot);
    }
    const left = rooms.leave(userId);
    if (!left.ok) return { ok: false, code: left.code };
    // Deliberate safety net: `playerRemoved` already made this socket leave the channel.
    void socket.leave(roomChannel(left.value.room.code));
    return OK;
  });

  on("room:setReady", ({ ready }) => {
    const result = rooms.setReady(userId, ready);
    return result.ok ? OK : { ok: false, code: result.code };
  });

  on("room:setLevel", ({ levelId }) => {
    const result = rooms.setLevel(userId, levelId);
    return result.ok ? OK : { ok: false, code: result.code };
  });

  on("room:setChef", async ({ chefId }) => {
    const result = rooms.setChef(userId, chefId);
    if (!result.ok) return { ok: false, code: result.code };
    // The next room this connection creates or joins must use the new chef (`memberOf` reads this).
    socket.data.user.chefId = chefId;
    try {
      await profiles.setChef(userId, chefId);
    } catch (error) {
      logger.error("saving the chef failed", {
        userId,
        errorClass: error instanceof Error ? error.constructor.name : typeof error,
      });
    }
    return OK;
  });

  on("room:start", () => {
    const started = rooms.start(userId);
    if (!started.ok) return { ok: false, code: started.code };
    launchMatch(started.value.room);
    return OK;
  });

  on("room:restart", () => {
    const restarted = rooms.restart(userId);
    if (!restarted.ok) return { ok: false, code: restarted.code };
    launchMatch(restarted.value.room);
    return OK;
  });

  on("room:backToLobby", () => {
    const result = rooms.backToLobby(userId);
    return result.ok ? OK : { ok: false, code: result.code };
  });

  on("room:resync", () => {
    const room = rooms.findByUser(userId);
    if (room === undefined) return { ok: false, code: "not_in_room" };
    const keyframe = launcher.keyframeFor(userId);
    const state: RoomState = room.toState();
    return keyframe === undefined ? { room: state } : { room: state, keyframe };
  });
}

/**
 * Turns room-manager notices into socket events: every change goes to the room's channel as
 * `room:state`; a closed room tells its channel `room:closed` and empties it; a removed player's
 * current socket leaves the channel (no `room:none`: that is only sent when a socket connects).
 */
export function createRoomBroadcaster(
  io: KcServer,
  connections: ConnectionRegistry,
): RoomManagerListener {
  return {
    roomChanged(room) {
      io.to(roomChannel(room.code)).emit("room:state", room.toState());
    },
    levelChanged(room) {
      io.to(roomChannel(room.code)).emit("room:levelChanged", { levelId: room.levelId });
    },
    roomClosed(room, reason) {
      const channel = roomChannel(room.code);
      io.to(channel).emit("room:closed", { reason });
      io.in(channel).socketsLeave(channel);
    },
    playerRemoved(room, userId) {
      void connections.current(userId)?.leave(roomChannel(room.code));
    },
  };
}
