import { useEffect, useRef } from "react";
import { NavigationType, useLocation, useNavigate, useNavigationType } from "react-router";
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

/** The last redirect: for which room phase (null = no room), to where, and from which history entry. */
interface Redirect {
  phase: RoomPhase | null;
  target: string;
  locationKey: string;
}

/**
 * Keeps the screen on the room's phase (network-protocol.md §6: the screen follows the phase the
 * server sent). It acts only while the session is authenticated (otherwise the route guards
 * decide) and the room is known (`roomKnown`: a fresh connection has had its `room:state` or
 * `room:none`, so a reload does not bounce through the menu).
 *
 * Loop-proof rule, whatever routes exist: the router remembers its last redirect (phase, target,
 * history entry). It redirects to `routeForPhase`'s target unless the target and the phase are the
 * same as in that last redirect AND either the history entry is the same one (StrictMode's second
 * effect run) or the player was moved here by a REPLACE navigation (a redirect: the catch-all
 * route, a guard, or this router itself). A player's own navigation (PUSH, or POP for back and
 * forward) to a path the phase does not allow is corrected every time. A change of phase or of
 * the room's presence always allows a new redirect.
 */
export function RoomPhaseRouter(): null {
  const status = useSession((s) => s.status);
  const roomKnown = useRoom((s) => s.roomKnown);
  const phase = useRoom((s) => s.room?.phase ?? null);
  const { pathname, key } = useLocation();
  const navigationType = useNavigationType();
  const navigate = useNavigate();
  const last = useRef<Redirect | null>(null);

  useEffect(() => {
    if (status !== "authenticated" || !roomKnown) return;
    const target = routeForPhase(useRoom.getState().room, pathname);
    if (target === null) return;
    const prev = last.current;
    const repeat =
      prev !== null &&
      prev.phase === phase &&
      prev.target === target &&
      (prev.locationKey === key || navigationType === NavigationType.Replace);
    if (repeat) return;
    last.current = { phase, target, locationKey: key };
    void navigate(target, { replace: true });
  }, [status, roomKnown, phase, pathname, key, navigationType, navigate]);

  return null;
}
