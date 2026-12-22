import { PlaneGeometry } from "three";
import type { PartSpec } from "../../geometry.js";
import { CHEF_STYLES, FOOD, PALETTE, THEMES } from "../../style/palette.js";
import { lighten, roundedRect } from "../../stations/shared.js";
import type { Vec3 } from "../../types.js";

/** Where the dressing sits. The upper wall is z -0.2 to 0.2; everything hangs on its front face (z = FACE). */
export const WALL = {
  bottom: 1.3,
  top: 2.6,
  halfDepth: 0.2,
  face: 0.2,
  windowY: 1.9,
  shelfY: 1.7,
  railY: 2.0,
  clockY: 2.2,
} as const;

/** Z of the utensil bar: where the handle of a hanging pan passes through it. */
export const RAIL_Z = WALL.face + 0.065;

/** Widths of what hangs on the wall. */
const SPANS = { shelf: 3, panes: 1.4, rail: 1.8, clock: 0.36 } as const;
/** The least space between two of them. */
const WALL_GAP = 0.13;

/**
 * The centre of each thing on a wall of `width` tiles, left to right: shelf, window, rail, clock, as
 * [centre, width]. On a wall under 14 tiles the shelf moves left so that it clears the window.
 */
export function wallPlan(width: number): Record<keyof typeof SPANS, readonly [number, number]> {
  const mid = width / 2;
  const shelfMax = mid - (SPANS.panes + SPANS.shelf) / 2 - WALL_GAP;
  return {
    shelf: [Math.min(width / 3, shelfMax), SPANS.shelf],
    panes: [mid, SPANS.panes],
    rail: [(2 * width) / 3, SPANS.rail],
    clock: [width - 1.3, SPANS.clock],
  };
}

const JAR_LIDS = [
  FOOD.carrot.raw,
  FOOD.herbs.raw,
  FOOD.egg.yolk,
  FOOD.rice.band,
  FOOD.onion.raw,
  CHEF_STYLES.blueberry.uniform,
] as const;

const JAR_PROFILE: readonly (readonly [number, number])[] = [
  [0, 0],
  [0.07, 0],
  [0.08, 0.015],
  [0.08, 0.15],
  [0.06, 0.175],
  [0.06, 0.19],
  [0, 0.19],
];

/** Plain wall parts (matte): the slab, both rails, the window frame, the shelf with its brackets, the rail brackets, the clock. */
export function wallMatteParts(width: number): PartSpec[] {
  const theme = THEMES["starter-kitchen"];
  const mid = width / 2;
  const plan = wallPlan(width);
  const [shelfX] = plan.shelf;
  const [railX] = plan.rail;
  const [clockX] = plan.clock;
  const frame = { w: SPANS.panes, h: 0.9, border: 0.07, mullion: 0.05, depth: 0.06 };
  const paneW = (frame.w - 2 * frame.border - frame.mullion) / 2;
  const paneH = (frame.h - 2 * frame.border - frame.mullion) / 2;
  const holes = ([-1, 1] as const).flatMap((sx) =>
    ([-1, 1] as const).map((sy) => {
      const cx = (sx * (paneW + frame.mullion)) / 2;
      const cy = (sy * (paneH + frame.mullion)) / 2;
      return [
        [cx - paneW / 2, cy - paneH / 2],
        [cx + paneW / 2, cy - paneH / 2],
        [cx + paneW / 2, cy + paneH / 2],
        [cx - paneW / 2, cy + paneH / 2],
      ] as const;
    }),
  );
  const clockZ = WALL.face + 0.02;
  const parts: PartSpec[] = [
    {
      shape: {
        kind: "roundedBox",
        size: [width, WALL.top - WALL.bottom, 2 * WALL.halfDepth],
        radius: 0.02,
        segments: 1,
      },
      color: theme.wallBody,
      position: [mid, (WALL.top + WALL.bottom) / 2, 0],
    },
    ...([2.5, 1.34] as const).map((y): PartSpec => ({
      shape: { kind: "roundedBox", size: [width, 0.06, 0.08], radius: 0.015, segments: 1 },
      color: theme.wallTrim,
      position: [mid, y, WALL.face + 0.04],
    })),
    {
      shape: {
        kind: "extrude",
        outline: roundedRect(frame.w, frame.h, 0.08, 3),
        holes,
        depth: frame.depth,
      },
      color: PALETTE.white,
      position: [mid, WALL.windowY, WALL.face],
    },
    {
      shape: { kind: "roundedBox", size: [SPANS.shelf, 0.05, 0.25], radius: 0.015, segments: 1 },
      color: theme.counterTop,
      position: [shelfX, WALL.shelfY, WALL.face + 0.125],
    },
    ...([-1.2, 1.2] as const).map((dx): PartSpec => ({
      shape: { kind: "roundedBox", size: [0.05, 0.14, 0.22], radius: 0.01, segments: 1 },
      color: theme.counterPanel,
      position: [shelfX + dx, WALL.shelfY - 0.09, WALL.face + 0.11],
    })),
    ...([-0.9, 0.9] as const).map((dx): PartSpec => ({
      shape: { kind: "roundedBox", size: [0.05, 0.08, 0.07], radius: 0.01, segments: 1 },
      color: theme.counterPanel,
      position: [railX + dx, WALL.railY, WALL.face + 0.035],
    })),
    {
      shape: {
        kind: "cylinder",
        radiusTop: 0.18,
        radiusBottom: 0.18,
        height: 0.04,
        radialSegments: 24,
      },
      color: PALETTE.white,
      rotation: [Math.PI / 2, 0, 0],
      position: [clockX, WALL.clockY, clockZ],
    },
    {
      shape: { kind: "roundedBox", size: [0.018, 0.12, 0.012], radius: 0.005, segments: 1 },
      color: PALETTE.ink,
      position: [clockX, WALL.clockY + 0.05, clockZ + 0.026],
    },
    {
      shape: { kind: "roundedBox", size: [0.022, 0.085, 0.012], radius: 0.005, segments: 1 },
      color: PALETTE.ink,
      rotation: [0, 0, -1.05],
      position: [clockX + 0.036, WALL.clockY + 0.02, clockZ + 0.022],
    },
  ];
  return parts;
}

/** The six jars on the shelf (glossy): a pale body and a lid in the ingredient's colour. */
export function jarParts(width: number): PartSpec[] {
  const [shelfX] = wallPlan(width).shelf;
  const top = WALL.shelfY + 0.025;
  return JAR_LIDS.flatMap((lid, i): PartSpec[] => {
    const x = shelfX + (i - 2.5) * 0.48;
    const z = WALL.face + 0.125;
    return [
      {
        shape: { kind: "lathe", points: JAR_PROFILE, segments: 14 },
        color: lighten(lid, 0.78),
        position: [x, top, z],
      },
      {
        shape: {
          kind: "cylinder",
          radiusTop: 0.065,
          radiusBottom: 0.065,
          height: 0.03,
          radialSegments: 14,
        },
        color: lid,
        position: [x, top + 0.205, z],
      },
    ];
  });
}

/** The utensil rail bar and the ladle (satin). */
export function railParts(width: number): PartSpec[] {
  const [railX] = wallPlan(width).rail;
  const z = RAIL_Z;
  const ladleX = railX + 0.6;
  return [
    {
      shape: { kind: "capsule", radius: 0.03, length: 1.7, capSegments: 4, radialSegments: 8 },
      color: PALETTE.steel,
      rotation: [0, 0, Math.PI / 2],
      position: [railX, WALL.railY, z],
    },
    {
      shape: { kind: "capsule", radius: 0.015, length: 0.38, capSegments: 3, radialSegments: 8 },
      color: PALETTE.steel,
      position: [ladleX, WALL.railY - 0.22, z],
    },
    {
      shape: { kind: "sphere", radius: 0.075, widthSegments: 12, heightSegments: 8 },
      color: PALETTE.steel,
      scale: [1, 1, 0.55],
      position: [ladleX, WALL.railY - 0.46, z],
    },
  ];
}

/** The four window panes (unlit). */
export function paneParts(width: number): PartSpec[] {
  const mid = width / 2;
  const border = 0.07;
  const mullion = 0.05;
  const paneW = (1.4 - 2 * border - mullion) / 2;
  const paneH = (0.9 - 2 * border - mullion) / 2;
  const pane = new PlaneGeometry(paneW, paneH);
  return ([-1, 1] as const).flatMap((sx) =>
    ([-1, 1] as const).map((sy): PartSpec => ({
      shape: { kind: "geometry", geometry: pane },
      color: lighten(PALETTE.water, 0.4),
      position: [
        mid + (sx * (paneW + mullion)) / 2,
        WALL.windowY + (sy * (paneH + mullion)) / 2,
        WALL.face + 0.03,
      ] as Vec3,
    })),
  );
}
