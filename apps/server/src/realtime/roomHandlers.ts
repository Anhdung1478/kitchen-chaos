import type { RoomState, Snapshot } from "@kc/shared";
import type { z } from "zod";
import type { ProfileService } from "../profile/profileService";
import type { Room, RoomErrorCode, RoomMember, RoomOutcome } from "../rooms/Room";
import type { RoomManager, RoomManagerListener } from "../rooms/RoomManager";
import type { Logger } from "../util/logger";
import type { ConnectionRegistry } from "./connections";
import { onLobbyRequest, roomChannel, type HandlerResult } from "./handle";
import { clientPayloadSchemas, type LobbyEvent } from "./schemas";
import type { ProgressReads } from "./progressReads";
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
  progress: ProgressReads;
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

  /**
   * Creates or joins with the player's progress, read first and only for a request that could
   * succeed. A socket that went away meanwhile takes no slot, which nobody would free. An unread
   * progress locks the stages instead of keeping the player out, and is read again in the
   * background. A second request while one is pending is answered `already_in_room`.
   */
  async function enter(
    refused: RoomErrorCode | null,
    take: (member: RoomMember) => RoomOutcome<Room>,
  ): Promise<HandlerResult> {
    if (refused !== null) return { ok: false, code: refused };
    const result = await progress.whileEntering(
      userId,
      ({ progress: loaded, read }): HandlerResult => {
        if (!socket.connected) return { ok: false, code: "not_in_room" };
        const taken = take({ ...memberOf(socket), progress: loaded });
        if (!taken.ok) return { ok: false, code: taken.code };
        void socket.join(roomChannel(taken.value.code));
        if (!read) progress.retry(userId);
        return { room: taken.value.toState() };
      },
    );
    return result ?? { ok: false, code: "already_in_room" };
  }

  on("room:create", () => enter(rooms.createRefusal(userId), (member) => rooms.create(member)));

  on("room:join", ({ code }) =>
    enter(rooms.joinRefusal(userId, code), (member) => rooms.join(member, code)),
  );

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
