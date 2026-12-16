import type { RoomState, Snapshot } from "@kc/shared";
import type { z } from "zod";
import type { ProfileService } from "../profile/profileService";
import type { Room, RoomMember } from "../rooms/Room";
import type { RoomManager, RoomManagerListener } from "../rooms/RoomManager";
import type { Logger } from "../util/logger";
import type { ConnectionRegistry } from "./connections";
import { onLobbyRequest, roomChannel, type HandlerResult } from "./handle";
import { clientPayloadSchemas, type LobbyEvent } from "./schemas";
import type { ConnectionHooks } from "./socketServer";
import type { SocketGuard } from "./socketGuard";
import type { KcServer, KcSocket } from "./types";

/** What starts a match (Task 15 replaces the no-op) and what a rejoining player is sent. */
export interface MatchLauncher {
  /** The room just entered its countdown; start the match for `room.toState().matchId`. */
  launch(room: Room): void;
  keyframeFor(userId: string): Snapshot | undefined;
}

export const noMatchLauncher: MatchLauncher = {
  launch() {
    // no match runtime yet
  },
  keyframeFor() {
    return undefined;
  },
};

export interface RoomHandlerDeps {
  rooms: RoomManager;
  profiles: ProfileService;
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
  const { rooms, profiles, guard, logger, launcher } = deps;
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

  on("room:create", () => {
    const created = rooms.create(memberOf(socket));
    if (!created.ok) return { ok: false, code: created.code };
    void socket.join(roomChannel(created.value.code));
    return { room: created.value.toState() };
  });

  on("room:join", ({ code }) => {
    const joined = rooms.join(memberOf(socket), code);
    if (!joined.ok) return { ok: false, code: joined.code };
    void socket.join(roomChannel(joined.value.code));
    return { room: joined.value.toState() };
  });

  on("room:leave", () => {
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

/**
 * What happens around a connection for rooms: an owner of a slot gets its socket into the room's
 * channel and the current state (the manager's `connect` notifies the channel); anyone else is
 * told `room:none {}`. A user's current socket going away marks the user disconnected.
 */
export function createRoomConnectionHooks(rooms: RoomManager): ConnectionHooks {
  return {
    connected(socket) {
      const { userId } = socket.data.user;
      const room = rooms.findByUser(userId);
      if (room === undefined) {
        socket.emit("room:none", {});
        return;
      }
      void socket.join(roomChannel(room.code));
      rooms.connect(userId);
    },
    disconnected(socket) {
      rooms.disconnect(socket.data.user.userId);
    },
  };
}
