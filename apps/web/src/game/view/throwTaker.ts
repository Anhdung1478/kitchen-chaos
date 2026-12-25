// Who or what the throw label hangs over: the end of a throw made now, where it is worth knowing.
import { TUNING } from "@kc/game-content";
import {
  facingVector,
  throwAimFor,
  type FlightEnd,
  type LevelRuntime,
  type StationInstance,
  type ThrowAimInput,
} from "@kc/game-core";

export type ThrowTaker = Exclude<FlightEnd, { by: "miss" }>;

/** How far apart the points of the line are that are looked at, in tiles. */
const LOOK_EVERY = 0.1;

/** On the straight way to the station the throw passes what is not floor: water, sky, a road, a plank. */
function overGap(
  level: LevelRuntime,
  { x, y, facing }: ThrowAimInput["body"],
  to: StationInstance,
): boolean {
  const dir = facingVector(facing);
  for (let d = 0; d <= TUNING.throwRange; d += LOOK_EVERY) {
    const tx = Math.floor(x + dir.x * d);
    const ty = Math.floor(y + dir.y * d);
    if (tx === to.x && ty === to.y) return false;
    if (level.tiles[ty * level.width + tx] !== "floor") return true;
  }
  return false;
}

/**
 * The teammate who would catch it, the board, grill or cookware that would take it, or the counter across
 * a gap. Null for a miss, for a crate or a counter on this side, which E serves as well, and for a
 * station within E's reach, where the action prompt is.
 */
export function throwTakerFor(input: ThrowAimInput): ThrowTaker | null {
  const end = throwAimFor(input);
  if (end === null || end.by === "miss") return null;
  if (end.by === "chef") return end;
  const { level, body } = input;
  const s = level.stations[end.stationId - 1];
  if (s === undefined || s.type === "crate") return null;
  if (Math.hypot(s.x + 0.5 - body.x, s.y + 0.5 - body.y) <= TUNING.targetRange) return null;
  if (s.type !== "counter" || overGap(level, body, s)) return end;
  // Of what can lie on a counter only cookware takes a throw.
  for (const { loc } of input.items.values())
    if (loc.t === "station" && loc.id === s.id) return end;
  return null;
}
