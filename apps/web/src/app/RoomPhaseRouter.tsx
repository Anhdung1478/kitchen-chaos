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

/** The loop breaker stops after this many redirects to one target for one phase… */
export const LOOP_LIMIT = 3;
/** …made within this window; the same window without a redirect lifts the stop. */
export const LOOP_WINDOW_MS = 2000;

/** The router's own recent redirects to one target for one phase. */
interface Breaker {
  phase: RoomPhase | null;
  target: string;
  /** When each counted redirect was made (`now()`). */
  times: number[];
  stopped: boolean;
}

/** What the router last looked at; a change in any of them lifts the stop. */
interface Seen {
  status: string;
  roomKnown: boolean;
  phase: RoomPhase | null;
}

function warnInDevelopment(target: string): void {
  if (import.meta.env.DEV) console.warn(`[kc] room route missing: ${target}`);
}

const defaultNow = (): number => performance.now();

/**
 * Keeps the screen on the room's phase (network-protocol.md §6: the screen follows the phase the
 * server sent).
 *
 * The rule, as implemented:
 * - Whenever the session is authenticated, the room is known (`roomKnown`: a fresh connection has
 *   had its `room:state` or `room:none`, so a reload does not bounce through the menu) and
 *   `routeForPhase(room, path)` gives a target, the router redirects there with replace, whatever
 *   the navigation type (PUSH, POP or REPLACE) that brought the player to the path. While the
 *   session is checking, anonymous or unreachable, the route guards decide.
 * - StrictMode: the router never redirects twice from the same history entry for the same phase
 *   and target (its effect runs twice on mount in development).
 * - Loop breaker (a safety net for a missing route): the router counts its own redirects to one
 *   target for one phase. When `LOOP_LIMIT` (3) of them fall within `LOOP_WINDOW_MS` (2 s), by
 *   `now()`, the next one is not made: the router stops redirecting to that target and reports
 *   "room route missing: <target>" once, in development only. The stop (and the count) is lifted
 *   when the phase changes, the room appears or disappears (the phase becomes or stops being
 *   null), `roomKnown` or the session status changes, or `LOOP_WINDOW_MS` has passed since the
 *   last counted redirect. It is not re-checked on a timer: the router tries again the next time it
 *   looks (a location, phase, status or `roomKnown` change).
 * - Settled at the target: when the location is at the counted target and stays there through
 *   one timer tick, the route exists, so the count is forgotten. A bounce from a missing route
 *   (the catch-all moves the player away in the same flush) never survives a timer tick, but a
 *   real route does. So a player who keeps leaving a room screen for a disallowed path is
 *   corrected every time, however quickly, as long as the room screen renders in between.
 */
export function RoomPhaseRouter({ now = defaultNow }: { now?: () => number } = {}): null {
  const status = useSession((s) => s.status);
  const roomKnown = useRoom((s) => s.roomKnown);
  const phase = useRoom((s) => s.room?.phase ?? null);
  const { pathname, key } = useLocation();
  const navigate = useNavigate();
  const breaker = useRef<Breaker | null>(null);
  const seen = useRef<Seen | null>(null);
  /** The last redirect issued, to skip StrictMode's second effect run on the same entry. */
  const issued = useRef<{ key: string; phase: RoomPhase | null; target: string } | null>(null);
  const reported = useRef(new Set<string>());

  useEffect(() => {
    const prev = seen.current;
    if (
      prev === null ||
      prev.status !== status ||
      prev.roomKnown !== roomKnown ||
      prev.phase !== phase
    ) {
      breaker.current = null;
    }
    seen.current = { status, roomKnown, phase };
    if (status !== "authenticated" || !roomKnown) return;

    const target = routeForPhase(useRoom.getState().room, pathname);
    if (target === null) {
      const counted = breaker.current;
      if (counted === null || counted.target !== pathname) return;
      // At the counted target: if the location is still here after a timer tick, the route exists.
      const timer = setTimeout(() => {
        if (breaker.current === counted) breaker.current = null;
      }, 0);
      return () => clearTimeout(timer);
    }

    const last = issued.current;
    if (last !== null && last.key === key && last.phase === phase && last.target === target) return;

    const t = now();
    let b = breaker.current;
    const lastTime = b?.times.at(-1);
    if (
      b === null ||
      b.phase !== phase ||
      b.target !== target ||
      (lastTime !== undefined && t - lastTime >= LOOP_WINDOW_MS)
    ) {
      b = { phase, target, times: [], stopped: false };
      breaker.current = b;
    }
    if (b.stopped) return;
    b.times = b.times.filter((at) => t - at < LOOP_WINDOW_MS);
    if (b.times.length >= LOOP_LIMIT) {
      b.stopped = true;
      if (!reported.current.has(target)) {
        reported.current.add(target);
        warnInDevelopment(target);
      }
      return;
    }
    b.times.push(t);
    issued.current = { key, phase, target };
    void navigate(target, { replace: true });
  }, [status, roomKnown, phase, pathname, key, navigate, now]);

  return null;
}
