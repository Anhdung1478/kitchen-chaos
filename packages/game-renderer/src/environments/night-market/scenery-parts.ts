import { PALETTE, THEMES } from "../../style/palette.js";
import { darken, lighten } from "../../stations/shared.js";
import { createPrng, type PartSpec } from "../../geometry.js";
import type { LevelLayout, Vec3 } from "../../types.js";
import { AWNING, awningParts } from "./awning-parts.js";

const theme = THEMES["night-market"];

/** The stalls behind the back wall and the skyline further back. */
export const BACKDROP = {
  stallZ: -2.5,
  stallSize: [2.5, 2.2, 0.6],
  stallFractions: [0.2, 0.5, 0.8],
  openingSize: [1.9, 0.55],
  openingY: 1.1,
  buildingRows: [
    { z: -6, count: 7, minHeight: 3, maxHeight: 5 },
    { z: -10, count: 5, minHeight: 4, maxHeight: 6 },
  ],
  windows: 12,
  windowSize: [0.35, 0.5],
  moon: { radius: 1.2, fractionX: 0.8, y: 9, z: -14 },
} as const;

/** Where the stall pot and the crates stand outside the grid; and the puddles and manholes on the ground. */
export const GROUND_PROPS = {
  puddles: [
    { x: -2.4, z: 3.2, r: 0.7 },
    { x: -1.9, z: 8.1, r: 0.5 },
    { x: 5.5, z: 13.2, r: 0.8 },
    { x: 12.6, z: 12.6, r: 0.6 },
    { x: 17.8, z: 6.0, r: 0.7 },
  ],
  /** Behind the back wall (z < 0) or beside the right wall (x > width). */
  manholes: [
    { x: -3.4, z: -1.2 },
    { x: 19.0, z: -1.6 },
    { x: 18.4, z: 10.4 },
  ],
} as const;

/** Where an awning run's stripes start: cells of row 1 that are not walls, in runs. */
function backRuns(layout: LevelLayout): { x: number; tiles: number }[] {
  const runs: { x: number; tiles: number }[] = [];
  let open: { x: number; tiles: number } | null = null;
  for (let x = 0; x < layout.width; x += 1) {
    if (layout.tiles[layout.width + x] !== "wall") {
      if (open === null) {
        open = { x, tiles: 0 };
        runs.push(open);
      }
      open.tiles += 1;
    } else {
      open = null;
    }
  }
  return runs;
}

/** The backing board along the wall top that the canopies hang from (it overlaps wall cells only). */
export function awningBoardParts(layout: LevelLayout): PartSpec[] {
  return backRuns(layout).map((run) => ({
    shape: { kind: "roundedBox", size: [run.tiles, 0.5, 0.15], radius: 0.01, segments: 1 },
    color: theme.wallBody,
    position: [run.x + run.tiles / 2, 1.55, 0.92],
  }));
}

/** The striped canopies over every stall of the back row. */
export function backAwningParts(layout: LevelLayout): PartSpec[] {
  const parts: PartSpec[] = [];
  let used = 0;
  for (const run of backRuns(layout)) {
    const stripes = Math.round(run.tiles / AWNING.stripe);
    parts.push(...awningParts(run.x, stripes, 1, used));
    used += stripes;
  }
  return parts;
}

/** Plain parts of the three stalls and the buildings behind them. */
export function backdropParts(layout: LevelLayout): PartSpec[] {
  const [sw, sh, sd] = BACKDROP.stallSize;
  const parts: PartSpec[] = [];
  for (const f of BACKDROP.stallFractions) {
    const x = layout.width * f;
    parts.push(
      {
        shape: { kind: "roundedBox", size: [sw, sh, sd], radius: 0.02, segments: 1 },
        color: theme.wallBody,
        position: [x, sh / 2, BACKDROP.stallZ],
      },
      {
        shape: { kind: "roundedBox", size: [sw + 0.1, 0.08, sd + 0.3], radius: 0.01, segments: 1 },
        color: theme.wallTrim,
        position: [x, 0.8, BACKDROP.stallZ + 0.15],
      },
    );
  }
  for (const b of buildings(layout)) {
    parts.push({
      shape: { kind: "roundedBox", size: b.size, radius: 0.02, segments: 1 },
      color: lighten(theme.background, 0.08),
      position: [b.x, b.size[1] / 2 - 0.5, b.z],
    });
  }
  return [...parts, ...stallAwningParts(layout), ...backPropParts()];
}

/** Stall awnings: the same striped canopy, over each opening. */
export function stallAwningParts(layout: LevelLayout): PartSpec[] {
  const [sw, , sd] = BACKDROP.stallSize;
  const stripes = Math.round(sw / AWNING.stripe);
  return BACKDROP.stallFractions.flatMap((f, i) =>
    awningParts(
      layout.width * f - sw / 2,
      stripes,
      BACKDROP.stallZ + sd / 2,
      i * AWNING.groupStripes,
    ),
  );
}

interface Building {
  x: number;
  z: number;
  size: Vec3;
}

function buildings(layout: LevelLayout): Building[] {
  const rng = createPrng(1606);
  const out: Building[] = [];
  for (const row of BACKDROP.buildingRows) {
    const step = (layout.width + 10) / row.count;
    for (let i = 0; i < row.count; i += 1) {
      const w = 2 + rng() * 2;
      const h = row.minHeight + rng() * (row.maxHeight - row.minHeight);
      out.push({ x: -5 + step * (i + 0.5) + (rng() - 0.5) * 0.6, z: row.z, size: [w, h, 2] });
    }
  }
  return out;
}

/** The lit windows: matrix placements (centre of each quad). */
export function windowPlacements(layout: LevelLayout): Vec3[] {
  const rng = createPrng(1607);
  const list = buildings(layout);
  const out: Vec3[] = [];
  for (let i = 0; i < BACKDROP.windows; i += 1) {
    const b = list[(i * 3) % list.length];
    if (b === undefined) continue;
    const span = Math.max(b.size[0] - 0.9, 0.1);
    out.push([
      b.x + (rng() - 0.5) * span,
      1 + rng() * (b.size[1] - 2.2),
      b.z + b.size[2] / 2 + 0.02,
    ]);
  }
  return out;
}

/** Unlit parts that never change: the stalls' lit openings, the moon and the pot's glowing broth. */
export function glowParts(layout: LevelLayout): PartSpec[] {
  const [, , sd] = BACKDROP.stallSize;
  const [ow, oh] = BACKDROP.openingSize;
  const parts: PartSpec[] = BACKDROP.stallFractions.map((f) => ({
    shape: { kind: "roundedBox", size: [ow, oh, 0.02], radius: 0.005, segments: 1 },
    color: PALETTE.glow,
    position: [layout.width * f, BACKDROP.openingY, BACKDROP.stallZ + sd / 2 + 0.011],
  }));
  const m = BACKDROP.moon;
  parts.push({
    shape: {
      kind: "cylinder",
      radiusTop: m.radius,
      radiusBottom: m.radius,
      height: 0.05,
      radialSegments: 24,
    },
    color: PALETTE.cream,
    position: [layout.width * m.fractionX, m.y, m.z],
    rotation: [Math.PI / 2, 0, 0],
  });
  parts.push({
    shape: {
      kind: "cylinder",
      radiusTop: 0.44,
      radiusBottom: 0.44,
      height: 0.02,
      radialSegments: 16,
    },
    color: PALETTE.glow,
    position: [POT.x, POT.stand + 0.25 * POT.scale + 0.005, POT.z],
  });
  return parts;
}

/** The steaming stall pot beside the grid: a stand, the pot lathe and a glowing broth. */
export const POT = { x: 5.6, z: -1.3, scale: 1.8, stand: 0.4 } as const;

export function puddleParts(): PartSpec[] {
  return GROUND_PROPS.puddles.map((p, i) => ({
    shape: {
      kind: "cylinder",
      radiusTop: p.r,
      radiusBottom: p.r,
      height: 0.01,
      radialSegments: 14,
    },
    color: darken(theme.accentB, 0.6),
    position: [p.x, -0.04, p.z],
    scale: [1, 1, 0.65 + 0.1 * (i % 3)],
    rotation: [0, i * 0.7, 0],
  }));
}

function manholeParts(m: { readonly x: number; readonly z: number }): PartSpec[] {
  return [
    {
      shape: {
        kind: "cylinder",
        radiusTop: 0.4,
        radiusBottom: 0.4,
        height: 0.02,
        radialSegments: 16,
      },
      color: PALETTE.steelDark,
      position: [m.x, -0.04, m.z],
    },
    {
      shape: { kind: "torus", radius: 0.3, tube: 0.015, radialSegments: 4, tubularSegments: 16 },
      color: PALETTE.ink,
      position: [m.x, -0.025, m.z],
      rotation: [Math.PI / 2, 0, 0],
    },
  ];
}

/** Everything behind the back wall that is not a building or a stall: two manhole covers, the stall pot and its stand. */
export function backPropParts(): PartSpec[] {
  const [first, second] = GROUND_PROPS.manholes;
  return [
    ...(first === undefined ? [] : manholeParts(first)),
    ...(second === undefined ? [] : manholeParts(second)),
    {
      shape: {
        kind: "cylinder",
        radiusTop: 0.5,
        radiusBottom: 0.55,
        height: POT.stand,
        radialSegments: 12,
      },
      color: PALETTE.ink,
      position: [POT.x, POT.stand / 2, POT.z],
    },
    ...stallPotParts(),
  ];
}

/** Beside the right wall (x > width): a manhole cover, three low stools and stacked crates. */
export function sideProps(layout: LevelLayout): PartSpec[] {
  const parts: PartSpec[] = [];
  const last = GROUND_PROPS.manholes[2];
  if (last !== undefined) parts.push(...manholeParts(last));
  const sx = layout.width + 1.6;
  for (const [x, z] of [
    [sx, 4.4],
    [sx + 0.3, 5.3],
    [sx - 0.3, 5.0],
  ] as const) {
    parts.push({
      shape: {
        kind: "cylinder",
        radiusTop: 0.17,
        radiusBottom: 0.17,
        height: 0.06,
        radialSegments: 10,
      },
      color: theme.accentA,
      position: [x, 0.33, z],
    });
    for (let leg = 0; leg < 3; leg += 1) {
      const a = (leg / 3) * Math.PI * 2;
      parts.push({
        shape: {
          kind: "cylinder",
          radiusTop: 0.015,
          radiusBottom: 0.015,
          height: 0.3,
          radialSegments: 5,
        },
        color: PALETTE.steelDark,
        position: [x + Math.cos(a) * 0.11, 0.15, z + Math.sin(a) * 0.11],
      });
    }
  }
  const crate = (x: number, y: number, z: number, yaw: number): PartSpec => ({
    shape: { kind: "roundedBox", size: [0.55, 0.4, 0.45], radius: 0.015, segments: 1 },
    color: theme.crateWood,
    position: [x, y, z],
    rotation: [0, yaw, 0],
  });
  const cx = layout.width + 1.7;
  parts.push(
    crate(cx, 0.2, 7.6, 0.1),
    crate(cx + 0.05, 0.2, 8.2, -0.05),
    crate(cx + 0.02, 0.6, 7.9, 0.25),
  );
  return parts;
}

/** The stall pot: the pot's red enamel lathe and cream rim, sized up and standing on its stand. */
export function stallPotParts(): PartSpec[] {
  const k = POT.scale;
  const profile = [
    [0.2, 0],
    [0.27, 0.02],
    [0.28, 0.25],
    [0.3, 0.27],
    [0.265, 0.27],
    [0.255, 0.04],
    [0, 0.04],
  ] as const;
  return [
    {
      shape: {
        kind: "lathe",
        points: profile.map(([r, y]) => [r * k, y * k] as const),
        segments: 20,
      },
      color: PALETTE.red,
      position: [POT.x, POT.stand, POT.z],
    },
    {
      shape: {
        kind: "torus",
        radius: 0.285 * k,
        tube: 0.02 * k,
        radialSegments: 5,
        tubularSegments: 20,
      },
      color: PALETTE.cream,
      position: [POT.x, POT.stand + 0.27 * k, POT.z],
      rotation: [Math.PI / 2, 0, 0],
    },
  ];
}
