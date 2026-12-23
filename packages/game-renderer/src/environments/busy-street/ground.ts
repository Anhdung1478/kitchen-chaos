import { createPrng, type PartSpec } from "../../geometry.js";
import type { LaneLayout, LevelLayout } from "../../types.js";
import { APRON } from "../apron-ground.js";
import { walkerGates } from "../facing.js";
import { COLORS, THEME } from "./palette.js";
import { block, flat, flatRect } from "./shapes.js";

/** Paint lies this high on the road: clear of it for the depth buffer, and flat for every rule about the play field. */
const PAINT = 0.0008;
const REACH = APRON.margin;

/** A rectangle given along and across a lane, turned to the lane's axis. */
function strip(
  lane: Pick<LaneLayout, "axis">,
  [along0, along1]: readonly [number, number],
  [across0, across1]: readonly [number, number],
  y: number,
  color: number,
): PartSpec {
  return lane.axis === "x"
    ? flatRect(along0, across0, along1, across1, y, color)
    : flatRect(across0, along0, across1, along1, y, color);
}

const lanesOf = (layout: LevelLayout): readonly LaneLayout[] => layout.lanes ?? [];
const lengthOf = (layout: LevelLayout, lane: LaneLayout): number =>
  lane.axis === "x" ? layout.width : layout.height;
const hasLane = (layout: LevelLayout, axis: LaneLayout["axis"], at: number): boolean =>
  lanesOf(layout).some((lane) => lane.axis === axis && lane.at === at);

/** Where walkers cross a lane: the lane, and the cell along it. */
export interface Crossing {
  readonly lane: LaneLayout;
  readonly along: number;
}

/**
 * The crossings of a level. The layout does not know the walkers' routes, but they run straight from a gate to the one
 * opposite: every lane in between is crossed there.
 */
export function crossingsOf(layout: LevelLayout): Crossing[] {
  const gates = walkerGates(layout);
  const isGate = (x: number, y: number): boolean => gates.some(([gx, gy]) => gx === x && gy === y);
  return lanesOf(layout).flatMap((lane) =>
    gates
      .filter(([x, y]) =>
        lane.axis === "x"
          ? y === 0 && isGate(x, layout.height - 1)
          : x === 0 && isGate(layout.width - 1, y),
      )
      .map(([x, y]) => ({ lane, along: lane.axis === "x" ? x : y })),
  );
}

/**
 * The road beyond the gates of the lanes along `axis`, out to the end of the ground, level with the road inside and
 * between kerbs: at the end where the axis starts, or where it ends.
 */
export function outerRoadParts(
  layout: LevelLayout,
  axis: LaneLayout["axis"],
  end: "start" | "end",
): PartSpec[] {
  const length = axis === "x" ? layout.width : layout.height;
  const [a0, a1] = end === "start" ? [-REACH, 0] : [length, length + REACH];
  const box = (c0: number, c1: number, top: number, color: number): PartSpec =>
    axis === "x"
      ? block([a0, APRON.y, c0], [a1, top, c1], color)
      : block([c0, APRON.y, a0], [c1, top, a1], color);
  return lanesOf(layout)
    .filter((lane) => lane.axis === axis)
    .flatMap(({ at }) => [
      box(at, at + 1, 0, COLORS.asphalt),
      ...(hasLane(layout, axis, at - 1) ? [] : [box(at - 0.1, at, 0.025, COLORS.kerb)]),
      ...(hasLane(layout, axis, at + 1) ? [] : [box(at + 1, at + 1.1, 0.025, COLORS.kerb)]),
    ]);
}

/** An arrow along the lane round `along`, pointing the way its cars drive. */
function arrow(lane: LaneLayout, along: number): PartSpec[] {
  const middle = lane.at + 0.5;
  const at = (u: number, v: number): readonly [number, number] =>
    lane.axis === "x"
      ? [along + lane.direction * u, middle + v]
      : [middle + v, along + lane.direction * u];
  return [
    flat(
      [at(-0.42, -0.045), at(0.06, -0.045), at(0.06, 0.045), at(-0.42, 0.045)],
      PAINT,
      COLORS.arrowPaint,
    ),
    flat([at(0.06, -0.16), at(0.42, 0), at(0.06, 0.16)], PAINT, COLORS.arrowPaint),
  ];
}

const DASH = { length: 0.55, gap: 0.45, width: 0.07 } as const;
const BARS = { perLane: 3, share: 0.52, overhang: 0.12 } as const;

/**
 * The paint on the road: a pale line along both edges, dashes between two lanes, an arrow the way the cars drive, and
 * white bars where walkers cross, or halfway through a kitchen whose road no walker crosses.
 */
export function roadPaintParts(layout: LevelLayout): PartSpec[] {
  const crossings = crossingsOf(layout);
  return lanesOf(layout).flatMap((lane) => {
    const length = lengthOf(layout, lane);
    const own = crossings.filter((c) => c.lane === lane).map((c) => c.along);
    // Every road shows a crossing: where no walker crosses one, it lies in the middle of the kitchen.
    const crossed = crossings.length > 0 ? own : [Math.floor((length - 1) / 2)];
    const isCrossed = (from: number, to: number): boolean =>
      crossed.some((c) => to > c - BARS.overhang - 0.1 && from < c + 1 + BARS.overhang + 0.1);
    const parts: PartSpec[] = [];
    if (!hasLane(layout, lane.axis, lane.at - 1))
      parts.push(strip(lane, [0, length], [lane.at, lane.at + 0.06], PAINT, COLORS.kerb));
    if (!hasLane(layout, lane.axis, lane.at + 1)) {
      parts.push(strip(lane, [0, length], [lane.at + 0.94, lane.at + 1], PAINT, COLORS.kerb));
    } else {
      const middle = lane.at + 1;
      const step = DASH.length + DASH.gap;
      for (let a = -REACH + DASH.gap / 2; a + DASH.length <= length + REACH; a += step) {
        if (isCrossed(a, a + DASH.length)) continue;
        parts.push(
          strip(
            lane,
            [a, a + DASH.length],
            [middle - DASH.width / 2, middle + DASH.width / 2],
            PAINT,
            COLORS.roadPaint,
          ),
        );
      }
    }
    const entry = lane.direction === 1 ? 0 : length;
    for (const share of [0.2, 0.7]) {
      const along = Math.round(entry + lane.direction * share * length) + 0.5;
      if (!isCrossed(along - 0.5, along + 0.5)) parts.push(...arrow(lane, along));
    }
    for (const along of crossed) {
      for (let i = 0; i < BARS.perLane; i += 1) {
        const middle = lane.at + (i + 0.5) / BARS.perLane;
        const half = BARS.share / BARS.perLane / 2;
        parts.push(
          strip(
            lane,
            [along - BARS.overhang, along + 1 + BARS.overhang],
            [middle - half, middle + half],
            PAINT,
            COLORS.roadPaint,
          ),
        );
      }
    }
    return parts;
  });
}

/** Single paving stones of another shade scattered over the pavement round the kitchen. */
export function pavementParts(layout: LevelLayout): PartSpec[] {
  const next = createPrng(409);
  const parts: PartSpec[] = [];
  const size = 0.5;
  const y = APRON.y + 0.004;
  const across = Math.round((layout.width + 10) / size);
  const down = Math.round((layout.height + 10) / size);
  for (let i = 0; i < across; i += 1) {
    for (let j = 0; j < down; j += 1) {
      const roll = next();
      const x = -5 + i * size;
      const z = -5 + j * size;
      if (x > -size && x < layout.width && z > -size && z < layout.height) continue;
      if (roll > 0.12) continue;
      const color = roll < 0.05 ? THEME.floorSide : THEME.floorB;
      parts.push(flatRect(x + 0.02, z + 0.02, x + size - 0.02, z + size - 0.02, y, color));
    }
  }
  return parts;
}
