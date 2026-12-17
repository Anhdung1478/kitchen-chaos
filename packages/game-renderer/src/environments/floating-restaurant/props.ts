import type { PartSpec } from "../../geometry.js";
import { createPrng } from "../../prng.js";
import { CHEF_STYLES, FOOD, PALETTE } from "../../style/palette.js";
import type { LevelLayout } from "../../types.js";
import { darken } from "../../stations/shared.js";
import { WATER } from "./water.js";

/** Lays an extruded outline (x, y) flat: the outline maps to (x, -z) and the depth rises along +y. */
const FLAT: [number, number, number] = [-Math.PI / 2, 0, 0];

/** The moored boat: its outline (long axis along z), hull depth, rim and where it sits outside the left deck. */
export const BOAT = {
  length: 1.8,
  beam: 0.6,
  depth: 0.35,
  sink: 0.12,
  rim: 0.05,
  gap: 0.55,
} as const;

/** A pointed boat outline `beam` wide and `length` long, long axis along y, counter-clockwise. */
function boatOutline(beam: number, length: number): (readonly [number, number])[] {
  const steps = 8;
  const right: (readonly [number, number])[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = -1 + (2 * i) / steps;
    // Full beam amidships, closing to a point at bow and stern.
    right.push([(beam / 2) * Math.sqrt(1 - t ** 4), (length / 2) * t]);
  }
  const left = right
    .slice(1, -1)
    .reverse()
    .map(([x, y]) => [-x, y] as const);
  return [...right, ...left];
}

/** The moored boat outside the left deck: a dark wooden hull, a cream rim and a cream seat plank. */
export function boatParts(layout: LevelLayout): PartSpec[] {
  const x = -(BOAT.gap + BOAT.beam / 2);
  const z = layout.height * 0.62;
  const bottom = WATER.y - BOAT.sink;
  const outline = boatOutline(BOAT.beam, BOAT.length);
  const inner = boatOutline(BOAT.beam - 2 * BOAT.rim, BOAT.length - 4 * BOAT.rim);
  return [
    {
      shape: { kind: "extrude", outline, depth: BOAT.depth },
      color: PALETTE.woodDark,
      rotation: FLAT,
      position: [x, bottom, z],
    },
    {
      shape: { kind: "extrude", outline, holes: [inner], depth: 0.03 },
      color: PALETTE.cream,
      rotation: FLAT,
      position: [x, bottom + BOAT.depth, z],
    },
    {
      shape: { kind: "roundedBox", size: [BOAT.beam - 0.1, 0.04, 0.16], radius: 0.01, segments: 1 },
      color: PALETTE.cream,
      position: [x, bottom + BOAT.depth - 0.06, z + 0.2],
    },
  ];
}

/** A disc of radius `r` with a wedge cut out at angle `turn`, counter-clockwise. */
function notchedDisc(r: number, turn: number): (readonly [number, number])[] {
  const notch = 0.5;
  const steps = 12;
  const out: (readonly [number, number])[] = [[0, 0]];
  for (let i = 0; i <= steps; i += 1) {
    const a = turn + notch / 2 + ((Math.PI * 2 - notch) * i) / steps;
    out.push([r * Math.cos(a), r * Math.sin(a)]);
  }
  return out;
}

/** Points in a band `near`..`far` tiles outside the grid, avoiding the boat; deterministic for a seed. */
function aroundGrid(
  layout: LevelLayout,
  count: number,
  seed: number,
  near: number,
  far: number,
): [number, number][] {
  const next = createPrng(seed);
  const { width, height } = layout;
  const boatX = -(BOAT.gap + BOAT.beam / 2);
  const boatZ = height * 0.62;
  const out: [number, number][] = [];
  while (out.length < count) {
    const side = Math.floor(next() * 4);
    const along = next();
    const off = near + (far - near) * next();
    const [x, z] =
      side === 0
        ? [-off, along * height]
        : side === 1
          ? [width + off, along * height]
          : side === 2
            ? [along * width, -off]
            : [along * width, height + off];
    const nearBoat = Math.abs(x - boatX) < 0.8 && Math.abs(z - boatZ) < BOAT.length / 2 + 0.4;
    const tooClose = out.some(([ox, oz]) => Math.hypot(ox - x, oz - z) < 0.7);
    if (!nearBoat && !tooClose) out.push([x, z]);
  }
  return out;
}

/** Fourteen lily pads in the water around the decks; three carry a pink flower. */
export function lilyPadParts(layout: LevelLayout): PartSpec[] {
  const next = createPrng(37);
  const parts: PartSpec[] = [];
  aroundGrid(layout, 14, 53, 0.45, 2.6).forEach(([x, z], i) => {
    const r = 0.15 + 0.15 * next();
    const turn = next() * Math.PI * 2;
    const y = WATER.y + 0.01;
    parts.push({
      shape: { kind: "extrude", outline: notchedDisc(r, turn), depth: 0.02 },
      color: FOOD.carrot.leaf,
      rotation: FLAT,
      position: [x, y, z],
    });
    if (i % 5 === 2) {
      parts.push({
        shape: { kind: "icosahedron", radius: 0.06, detail: 0 },
        color: CHEF_STYLES.peach.accent,
        scale: [1, 0.7, 1],
        position: [x + r * 0.15, y + 0.06, z - r * 0.15],
      });
    }
  });
  return parts;
}

/** Low green hills on the far shore, 25 to 35 units from the grid's centre, all behind the decks (negative z). */
export function hillParts(layout: LevelLayout): PartSpec[] {
  const next = createPrng(19);
  const cx = layout.width / 2;
  const cz = layout.height / 2;
  const color = darken(FOOD.herbs.mound, 0.3);
  const parts: PartSpec[] = [];
  const count = 9;
  for (let i = 0; i < count; i += 1) {
    // Spread over the back arc, from left-behind to right-behind.
    const a = Math.PI * (1.15 + (0.7 * (i + next() * 0.6)) / count);
    const d = 25 + 10 * next();
    const r = 2.5 + 2.5 * next();
    const x = cx + d * Math.cos(a);
    const z = Math.min(cz + d * Math.sin(a), -r - 1);
    parts.push({
      shape: {
        kind: "sphere",
        radius: r,
        widthSegments: 14,
        heightSegments: 7,
        thetaLength: Math.PI / 2,
      },
      color,
      scale: [1, 0.3 + 0.15 * next(), 1],
      position: [x, WATER.y - 0.05, z],
    });
  }
  return parts;
}

/** The low sun: an unlit disc facing the camera near the horizon, behind the decks. */
export function sunParts(layout: LevelLayout): PartSpec[] {
  return [
    {
      shape: { kind: "cylinder", radiusTop: 3, radiusBottom: 3, height: 0.02, radialSegments: 28 },
      color: PALETTE.glow,
      rotation: [Math.PI / 2, 0, 0],
      position: [layout.width / 2 + 6, 3.2, layout.height / 2 - 42],
    },
  ];
}
