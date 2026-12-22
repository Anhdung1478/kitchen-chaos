import type { MatchCoordinator } from "../match/MatchCoordinator";
import type { ResultSaver } from "../persistence/resultSaver";
import type { RoomManager } from "../rooms/RoomManager";
import type { ConnectionRegistry } from "./connections";
import { roomChannel } from "./handle";
import type { KcSocket } from "./types";

// A player's presence (network-protocol.md §2, §3 "Lifecycle rules", §6): the server-driven
// rejoin when a socket connects and the slot hold when a user's current socket goes away. The
// client keeps no room code: the server decides where a returning user belongs.

/**
 * Runs once the socket is authenticated and registered as its user's current socket. A user with
 * no slot is told `room:none {}` and nothing else. A slot owner's socket joins the room's channel
 * and the player is marked connected, which broadcasts `room:state` (this socket included); then,
 * by phase:
 * - countdown / playing: `matches.playerConnected`, which marks the slot connected again unless
 *   the player was still marked connected (this socket took over a live one, so the engine never
 *   saw a disconnect) and always sends this socket `match:start` with a keyframe for its slot;
 * - results: the match's result again (`match:end`, then `match:saved` if it is saved);
 * - lobby: nothing more.
 * Everything runs synchronously inside the connection handler, so these events reach the client
 * before the answer to any request it sends next. `replaced` says whether a live socket was taken
 * over; the decision uses the room's own connected flag, which the engine's slot mirrors (the
 * two agree: a user is marked away only when their current socket goes).
 */
export function onSocketConnected(
  socket: KcSocket,
  deps: {
    rooms: RoomManager;
    matches: MatchCoordinator;
    saver: Pick<ResultSaver, "outcomeFor">;
    replaced: boolean;
  },
): void {
  const { rooms, matches, saver } = deps;
  const { userId } = socket.data.user;
  const room = rooms.findByUser(userId);
  if (room === undefined) {
    socket.emit("room:none", {});
    return;
  }
  const wasConnected = room.player(userId)?.connected === true;
  void socket.join(roomChannel(room.code));
  rooms.connect(userId);
  if (room.phase === "countdown" || room.phase === "playing") {
    matches.playerConnected(userId, wasConnected);
  } else if (room.phase === "results") {
    resendResult(socket, matches, saver, room.code);
  }
}

/**
 * Runs when a user's current socket disconnected (the caller has already forgotten it; a replaced
 * socket's disconnect never gets here). The player is marked away and the slot is held (the room
 * manager's timers); during the countdown or play the slot is also marked disconnected in the
 * match. A user who has a live socket again is not away: nothing happens.
 */
export function onSocketDisconnected(
  socket: KcSocket,
  deps: { rooms: RoomManager; matches: MatchCoordinator; connections: ConnectionRegistry },
): void {
  const { rooms, matches, connections } = deps;
  const { userId } = socket.data.user;
  if (connections.current(userId) !== undefined) return;
  const room = rooms.findByUser(userId);
  if (room === undefined) return;
  rooms.disconnect(userId);
  if (room.phase === "countdown" || room.phase === "playing") matches.playerDisconnected(userId);
}

/**
 * A rejoin in the results phase gets the result again, so a reloaded page can show the results
 * screen (ruling). Right after `match:end` comes `match:saved` when the result saver has an
 * outcome for the match (while the save is pending, the saver sends it to everyone when done).
 */
function resendResult(
  socket: KcSocket,
  matches: MatchCoordinator,
  saver: Pick<ResultSaver, "outcomeFor">,
  code: string,
): void {
  const result = matches.lastResult(code);
  if (result === undefined) return;
  socket.emit("match:end", result);
  const outcome = saver.outcomeFor(result.matchId);
  if (outcome !== undefined) {
    const { personalBests, openedStages } = outcome;
    socket.emit("match:saved", {
      matchId: result.matchId,
      personalBests,
      openedStages: openedStages[socket.data.user.userId] ?? [],
    });
  }
}
