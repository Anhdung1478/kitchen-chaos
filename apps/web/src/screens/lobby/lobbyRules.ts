import { listLevels } from "@kc/game-content";
import { MAX_PLAYERS, MIN_PLAYERS } from "@kc/shared";
import type { RoomState } from "../../net/protocol";

export type StartHint = "notHost" | "needPlayers" | "needReady";

/** Mirrors the server's rules for room:start; the server stays the judge. */
export function startState(
  room: RoomState,
  myUserId: string,
): { canStart: boolean; hint: StartHint | null } {
  if (room.hostUserId !== myUserId) return { canStart: false, hint: "notHost" };
  const connected = room.players.filter((p) => p.connected);
  if (connected.length < MIN_PLAYERS) return { canStart: false, hint: "needPlayers" };
  if (connected.some((p) => !p.ready)) return { canStart: false, hint: "needReady" };
  return { canStart: true, hint: null };
}

/** The player count a map is shown for: connected players, clamped to 2..4. */
export function effectivePlayerCount(room: RoomState): 2 | 3 | 4 {
  const n = room.players.filter((p) => p.connected).length;
  const clamped = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, n));
  return clamped as 2 | 3 | 4;
}

/** Level ids for the map picker; the test kitchen only in test mode. */
export function pickableLevels(mode: string): readonly string[] {
  return listLevels({ includeTest: mode === "test" }).map((l) => l.id);
}
