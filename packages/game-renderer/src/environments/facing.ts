import type { Facing, LaneLayout, LevelLayout } from "../types.js";

/** South (y + 1), east, west, north: the order in which a station looks for floor to face. */
export const NEIGHBOURS: readonly (readonly [dx: number, dy: number, facing: Facing])[] = [
  [0, 1, 0],
  [1, 0, 1],
  [-1, 0, 3],
  [0, -1, 2],
];

function isWalkable(layout: LevelLayout, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= layout.width || y >= layout.height) return false;
  const tile = layout.tiles[y * layout.width + x];
  // A gate is solid like a wall.
  if (tile !== "floor" && tile !== "gangplank" && tile !== "road" && tile !== "plank") return false;
  return !layout.stations.some((s) => s.x === x && s.y === y);
}

/**
 * The facing of the station at (x, y): towards its first walkable neighbour (floor, gangplank, road or plank, not a
 * station cell) in the order south → 0, east → 1, west → 3, north → 2; 0 when it has none. A dish rack faces the way
 * its sink does wherever it can, so that the two stand as one.
 */
export function inferFacing(layout: LevelLayout, x: number, y: number): Facing {
  const at = (cx: number, cy: number) => layout.stations.find((s) => s.x === cx && s.y === cy);
  if (at(x, y)?.type === "dish-rack") {
    const sink = NEIGHBOURS.map(([dx, dy]) => at(x + dx, y + dy)).find((s) => s?.type === "sink");
    if (sink !== undefined) {
      const facing = sink.facing ?? inferFacing(layout, sink.x, sink.y);
      const ahead = NEIGHBOURS.find((n) => n[2] === facing);
      if (ahead !== undefined && isWalkable(layout, x + ahead[0], y + ahead[1])) return facing;
    }
  }
  for (const [dx, dy, facing] of NEIGHBOURS) {
    if (isWalkable(layout, x + dx, y + dy)) return facing;
  }
  return 0;
}

/** The yaw that turns a model's front (+z) to `facing`: 0 → 0, 1 → π/2, 2 → π, 3 → 3π/2. */
export function facingYaw(facing: Facing): number {
  return (facing * Math.PI) / 2;
}

/** The yaw that turns a model's front (+z) towards a pose's angle (0 = east, clockwise seen from above). */
export function yawOfAngle(angle: number): number {
  return Math.PI / 2 - angle;
}

/** The yaw that turns a gate's front (+z) into the kitchen, from the border cell (x, y). */
export function gateYaw(layout: LevelLayout, x: number, y: number): number {
  if (y === 0) return 0;
  if (y === layout.height - 1) return Math.PI;
  return x === 0 ? Math.PI / 2 : -Math.PI / 2;
}

/** The car lane that runs over the cell (x, y). */
export function laneAt(layout: LevelLayout, x: number, y: number): LaneLayout | undefined {
  return layout.lanes?.find((lane) => (lane.axis === "x" ? y : x) === lane.at);
}

/** The gates walkers use: every gate that is not the end of a car lane. */
export function walkerGates(layout: LevelLayout): [number, number][] {
  const gates: [number, number][] = [];
  layout.tiles.forEach((tile, i) => {
    const x = i % layout.width;
    const y = Math.floor(i / layout.width);
    if (tile === "gate" && laneAt(layout, x, y) === undefined) gates.push([x, y]);
  });
  return gates;
}
