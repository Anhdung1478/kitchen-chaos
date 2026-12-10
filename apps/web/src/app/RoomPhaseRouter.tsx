import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router";
import type { RoomPhase, RoomState } from "../net/protocol";
import { useRoom } from "../state/room";
import { useSession } from "../state/session";
import { PATHS } from "./paths";

const ROOM_PATHS: ReadonlySet<string> = new Set([PATHS.lobby, PATHS.game, PATHS.results]);
/** Screens a player may browse while waiting in the lobby. */
const LOBBY_BROWSABLE: ReadonlySet<string> = new Set([
  PATHS.settings,
  PATHS.howToPlay,
  PATHS.profile,
  PATHS.history,
]);
const PHASE_PATHS: Readonly<Record<RoomPhase, string>> = {
  lobby: PATHS.lobby,
  countdown: PATHS.game,
  playing: PATHS.game,
  results: PATHS.results,
};

/** Where the room phase says the player belongs, or null to stay where they are. Pure. */
export function routeForPhase(room: RoomState | null, currentPath: string): string | null {
  if (room === null) return ROOM_PATHS.has(currentPath) ? PATHS.menu : null;
  if (room.phase === "lobby" && LOBBY_BROWSABLE.has(currentPath)) return null;
  const target = PHASE_PATHS[room.phase];
  return target === currentPath ? null : target;
}

/**
 * Keeps the screen on the room's phase (network-protocol.md §6: the screen follows the phase the
 * server sent). Only for a logged-in player: while the session is checking, anonymous or
 * unreachable, the route guards decide.
 */
export function RoomPhaseRouter(): null {
  const status = useSession((s) => s.status);
  const phase = useRoom((s) => s.room?.phase ?? null);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  /** The last redirect made, so StrictMode's second effect run does not repeat it. */
  const lastRedirect = useRef<string | null>(null);

  useEffect(() => {
    if (status !== "authenticated") return;
    const target = routeForPhase(useRoom.getState().room, pathname);
    if (target === null) {
      lastRedirect.current = null;
      return;
    }
    const redirect = `${pathname}>${target}`;
    if (lastRedirect.current === redirect) return;
    lastRedirect.current = redirect;
    void navigate(target, { replace: true });
  }, [status, phase, pathname, navigate]);

  return null;
}
