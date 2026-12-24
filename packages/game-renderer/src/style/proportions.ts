import type { ModelFamily } from "../keys.js";
import type { ModelAnchors } from "../meta";
import { createPrng } from "../prng.js";

const COUNTER_TOP = 0.62;

export const DIMENSIONS = {
  /** Top surface of every counter-type station; items sit here. */
  counterTop: COUNTER_TOP,
  stationFootprint: 0.96,
  wallHeight: { back: 1.3, side: 0.9, front: 0.28 },
  /** Without hat. */
  chefHeight: 1.08,
  /** How far a carried item's lowest point is held above a counter top, so it clears the counter the chef stands against. */
  carryClearance: 0.02,
  /** Bottom of a carried item above the floor: the counter top plus the clearance. */
  carryHeight: COUNTER_TOP + 0.02,
  /** Scale the chef rig applies to a carried item (not to the carry bone, so effects attached there keep their size). */
  carryScale: 0.85,
  /** Scale of an ingredient (and of bread with fillings) in the hands, absolute (1 is its size on a counter): small things need more than a container. */
  carryScaleIngredient: 1.2,
  stationTop: 0.07,
  itemMaxHeight: 0.4,
} as const;

export const BEVEL = { station: 0.05, stationTop: 0.03, item: 0.035, piece: 0.015 } as const;

export const SEGMENTS = {
  roundedBoxLarge: 2,
  roundedBoxSmall: 1,
  radialLarge: 24,
  radialItem: 16,
  radialPiece: 10,
  capsuleCap: 4,
} as const;

export const MATERIAL_SETTINGS = {
  matte: { roughness: 0.82, metalness: 0 },
  glossy: { roughness: 0.35, metalness: 0 },
  satin: { roughness: 0.45, metalness: 0.2 },
  liquid: { roughness: 0.12, metalness: 0 },
  translucent: { roughness: 0.25, metalness: 0, opacity: 0.55 },
  shadowBlob: { opacity: 0.28 },
} as const;

/** [x, z, yawDeg] and, for stacked pieces, a fourth element: the y offset. */
export type PieceSlot = readonly [x: number, z: number, yawDeg: number, y?: number];

const round4 = (value: number): number => Math.round(value * 1e4) / 1e4;

function fan(count: number, radius: number, halfArcDeg: number): readonly PieceSlot[] {
  const raw = Array.from({ length: count }, (_, i) => {
    const deg = -halfArcDeg + (2 * halfArcDeg * i) / (count - 1);
    const rad = (deg * Math.PI) / 180;
    return [radius * Math.sin(rad), radius * Math.cos(rad), deg] as const;
  });
  const meanX = raw.reduce((sum, slot) => sum + slot[0], 0) / count;
  const meanZ = raw.reduce((sum, slot) => sum + slot[1], 0) / count;
  return raw.map(([x, z, yaw]) => [round4(x - meanX), round4(z - meanZ), yaw] as const);
}

function pile6(): readonly PieceSlot[] {
  const ring = [0, 90, 180, 270].map((deg) => {
    const rad = (deg * Math.PI) / 180;
    return [round4(0.11 * Math.sin(rad)), round4(0.11 * Math.cos(rad)), deg, 0] as const;
  });
  return [...ring, [0, 0, 20, 0], [0, 0, 65, 0.06]];
}

function scatter(count: number, radius: number, seed: number): readonly PieceSlot[] {
  const next = createPrng(seed);
  return Array.from({ length: count }, () => {
    const r = radius * Math.sqrt(next());
    const angle = next() * Math.PI * 2;
    const yaw = next() * 360;
    return [round4(r * Math.cos(angle)), round4(r * Math.sin(angle)), round4(yaw)] as const;
  });
}

export const PIECE_LAYOUTS = {
  fan4: fan(4, 0.12, 45),
  fan5: fan(5, 0.14, 60),
  fan6: fan(6, 0.15, 70),
  pile6: pile6(),
  scatter14: scatter(14, 0.16, 7),
} as const;

/** Performance budgets from the plan. triangles is null where the plan says "capacity-bound"; effects drawCalls is 6 particle + 2 text + 3 overlay. */
export interface Budget {
  readonly triangles: number | null;
  readonly drawCalls: number;
}

/** Keeps the keys literal while giving every entry the same type. */
function budgetTable<K extends string>(table: Record<K, Budget>): Readonly<Record<K, Budget>> {
  return table;
}

/**
 * The budgets count the objects of the scene in a single pass, and so do the tests. A real frame draws more on top:
 * the shadows, and at High ambient occlusion and bloom too. Do not hold what a browser draws against `frame`: four
 * players on the last stage of the Floating Restaurant were measured at High, all passes, at 282,815 triangles and
 * 142 draw calls at the start, and 294,755 and 165 with a fire on all 16 places that can burn there.
 */
export const BUDGETS = budgetTable({
  ingredient: { triangles: 1500, drawCalls: 2 },
  "filled-bread": { triangles: 5000, drawCalls: 3 },
  "plated-bread": { triangles: 5000, drawCalls: 3 },
  cookware: { triangles: 2500, drawCalls: 3 },
  container: { triangles: 2500, drawCalls: 3 },
  item: { triangles: 2500, drawCalls: 3 },
  dish: { triangles: 5000, drawCalls: 3 },
  station: { triangles: 3500, drawCalls: 5 },
  tile: { triangles: 400, drawCalls: 2 },
  chef: { triangles: 4000, drawCalls: 9 },
  env: { triangles: 60000, drawCalls: 16 },
  walker: { triangles: 1500, drawCalls: 3 },
  vehicle: { triangles: 2500, drawCalls: 3 },
  hazard: { triangles: 600, drawCalls: 2 },
  prop: { triangles: 1500, drawCalls: 4 },
  gangplank: { triangles: 1500, drawCalls: 4 },
  levelStatic: { triangles: 180000, drawCalls: 24 },
  effects: { triangles: null, drawCalls: 11 },
  frame: { triangles: 300000, drawCalls: 140 },
});

/** Anchors a model of a family has by default. */
export const DEFAULT_ANCHORS: Record<ModelFamily, ModelAnchors> = {
  chef: {},
  ingredient: {},
  "filled-bread": {},
  "plated-bread": {},
  cookware: { contents: [[0, 0.2, 0]], contentScale: 0.55 },
  container: { contents: [[0, 0.03, 0]], contentScale: 0.6 },
  item: {},
  dish: {},
  station: { top: [0, 0.62, 0], ring: [0, 1.15, 0] },
  tile: {},
  walker: {},
  vehicle: {},
  hazard: {},
  prop: {},
  env: {},
};
