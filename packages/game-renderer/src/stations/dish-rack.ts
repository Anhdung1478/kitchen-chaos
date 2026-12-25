import type { Object3D } from "three";
import { createPile, STACK_STEPS } from "../cookware/stacks.js";
import type { PartSpec } from "../geometry.js";
import type { ModelAnchors } from "../meta.js";
import type { ModelContext, ModelSide } from "../registry.js";
import { PALETTE } from "../style/palette.js";
import { COUNTER } from "./counter-body.js";
import { counterStation } from "./counter.js";
import { boxFaces, darken } from "./shared.js";
import { lipParts } from "./washing.js";

export const DISH_RACK_ANCHORS = {
  top: [0, 0.62, 0],
  ring: [0, 1.2, 0],
} as const satisfies ModelAnchors;

export const DISH_RACK = {
  /** Clean dishes on it are drawn at this scale, so that a pile of plates and one of bowls stand side by side. */
  dishScale: 0.8,
  capacity: { plates: 10, bowls: 8 },
  /** Where the two piles stand: plates front left, bowls back right, clear of the pegs on either side. */
  plates: [-0.185, 0.18],
  bowls: [0.175, -0.165],
  /** The wooden rail with its row of pegs. */
  rail: { at: -0.39, half: 0.42, radius: 0.026 },
  /** The pegs lean away from the dishes. */
  peg: { count: 6, radius: 0.02, height: 0.22, lean: 0.3 },
  /** The drain grooves: how far apart they start and how close they come where the water runs off. */
  groove: { count: 5, width: 0.028, from: -0.4, to: 0.42, start: 0.17, end: 0.095 },
} as const;

/** A wooden rail with a row of upright pegs, along the back, or on the right where the sink stands at the back. */
function pegParts(joined: ModelSide | null): PartSpec[] {
  const { rail, peg } = DISH_RACK;
  const aside = joined === "back";
  // Along the back, `along` is x and `rail.at` is z; on the right the rail turns with its pegs.
  const place = (along: number, y: number, away = 0): [number, number, number] =>
    aside ? [away - rail.at, y, along] : [along, y, rail.at - away];
  const span = 2 * (rail.half - 0.05);
  const middle = peg.height / 2;
  const out = Math.sin(peg.lean) * middle;
  return [
    {
      shape: {
        kind: "capsule",
        radius: rail.radius,
        length: 2 * (rail.half - rail.radius),
        radialSegments: 8,
        capSegments: 2,
      },
      color: PALETTE.woodDark,
      rotation: aside ? [Math.PI / 2, 0, 0] : [0, 0, Math.PI / 2],
      position: place(0, COUNTER.top + rail.radius),
    },
    ...Array.from({ length: peg.count }, (_, i): PartSpec => ({
      shape: {
        kind: "capsule",
        radius: peg.radius,
        length: peg.height - 2 * peg.radius,
        radialSegments: 8,
        capSegments: 2,
      },
      color: PALETTE.wood,
      rotation: aside ? [0, 0, -peg.lean] : [-peg.lean, 0, 0],
      position: place(
        (i / (peg.count - 1) - 0.5) * span,
        COUNTER.top + rail.radius + Math.cos(peg.lean) * middle,
        out,
      ),
    })),
  ];
}

/** The turn that takes a model's right (+x) to a side. */
const TURN: Readonly<Record<ModelSide, number>> = {
  right: 0,
  back: Math.PI / 2,
  left: Math.PI,
  front: -Math.PI / 2,
};

/** Drain grooves in the steel, drawing together towards the sink. */
function grooveParts(joined: ModelSide | null): PartSpec[] {
  const { count, width, from, to, start, end } = DISH_RACK.groove;
  const turn = TURN[joined ?? "right"];
  const y = COUNTER.top + 0.003;
  return Array.from({ length: count }, (_, i): PartSpec => {
    const n = i - (count - 1) / 2;
    const [x, z] = [(from + to) / 2, (n * (start + end)) / 2];
    const [dx, dz] = [to - from, n * (end - start)];
    const half = Math.hypot(dx, dz) / 2;
    return {
      shape: {
        kind: "geometry",
        geometry: boxFaces([-half, -0.002, -width / 2], [half, 0, width / 2], ["py"]),
      },
      color: darken(PALETTE.steel, 0.22),
      rotation: [0, turn - Math.atan2(dz, dx), 0],
      position: [
        x * Math.cos(turn) + z * Math.sin(turn),
        y,
        z * Math.cos(turn) - x * Math.sin(turn),
      ],
    };
  });
}

/** The full steel top, with its underside: that is what the outline draws below the edge in front. */
function topPart(): PartSpec {
  const h = COUNTER.half;
  return {
    shape: {
      kind: "geometry",
      geometry: boxFaces(
        [-h, COUNTER.slabBottom, -h],
        [h, COUNTER.top, h],
        ["px", "nx", "py", "ny", "pz", "nz"],
      ),
    },
    color: PALETTE.steel,
  };
}

/**
 * The dish rack beside a sink, where a washed dish lands: a steel draining top level with the sink's and inside the
 * same lip, a wooden rail of pegs, and clean plates and bowls in a pile each, empty at first.
 */
export function createDishRack(ctx: ModelContext): Object3D {
  const { joined } = ctx.variant;
  return counterStation(ctx, {
    type: "dish-rack",
    anchors: DISH_RACK_ANCHORS,
    top: null,
    bodyExtras: () => pegParts(joined),
    details: () => grooveParts(joined),
    layers: [{ name: "steel", material: "satin", parts: () => [topPart(), ...lipParts(joined)] }],
    extras: () => {
      const { dishScale, capacity, plates, bowls } = DISH_RACK;
      const scaled = ([x, z]: readonly [number, number]) => [x / dishScale, z / dishScale] as const;
      const pile = createPile(ctx.kit, {
        dirty: false,
        ...capacity,
        apart: { plates: scaled(plates), bowls: scaled(bowls) },
        // The dishes are smaller here, their piles rise as elsewhere.
        steps: {
          plate: STACK_STEPS.clean.plate / dishScale,
          bowl: STACK_STEPS.clean.bowl / dishScale,
        },
      });
      pile.position.set(0, COUNTER.top, 0);
      pile.scale.setScalar(dishScale);
      return [pile];
    },
  });
}
