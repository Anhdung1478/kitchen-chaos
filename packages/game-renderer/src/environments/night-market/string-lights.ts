import {
  Color,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  type BufferGeometry,
} from "three";
import { bakeParts, createPrng, type PartSpec } from "../../geometry.js";
import type { RendererKit } from "../../kit.js";
import { CHEF_STYLES, PALETTE, THEMES } from "../../style/palette.js";
import type { LevelLayout, Vec3 } from "../../types.js";

/** The string-light rig: poles, strands, bulbs. All numbers in tiles. */
export const LIGHTS = {
  poleHeight: 2.8,
  poleRadius: 0.05,
  /** How far outside the grid the poles stand. */
  outset: 0.6,
  backZ: -0.5,
  backSag: 0.35,
  sideSag: 0.3,
  diagonalY: 3.2,
  diagonalSag: 0.4,
  cableRadius: 0.01,
  bulbSpacing: 0.35,
  bulbRadius: 0.05,
  segments: 16,
} as const;

/** Bulb colours, cycling by instance index. */
export const BULB_COLORS: readonly number[] = [
  PALETTE.glow,
  CHEF_STYLES.peach.accent,
  THEMES["floating-restaurant"].accentB,
  PALETTE.cream,
];

/** A parabola from `a` to `b` whose middle hangs `sag` below the straight line: `segments + 1` points. */
export function catenary(a: Vec3, b: Vec3, sag: number, segments: number): Vec3[] {
  const points: Vec3[] = [];
  for (let i = 0; i <= segments; i += 1) {
    const t = i / segments;
    points.push([
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t - 4 * sag * t * (1 - t),
      a[2] + (b[2] - a[2]) * t,
    ]);
  }
  // Exact ends, whatever the rounding.
  points[0] = a;
  points[segments] = b;
  return points;
}

/** Points on the polyline `line`, one every `spacing` of arc length, starting at its first point. */
export function pointsAlong(line: readonly Vec3[], spacing: number): Vec3[] {
  const out: Vec3[] = [];
  let next = 0;
  let walked = 0;
  for (let i = 0; i + 1 < line.length; i += 1) {
    const p = line[i];
    const q = line[i + 1];
    if (p === undefined || q === undefined) continue;
    const length = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
    while (next <= walked + length + 1e-9) {
      const t = length === 0 ? 0 : (next - walked) / length;
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t]);
      next += spacing;
    }
    walked += length;
  }
  return out;
}

/** Pole feet (x, z): the four corners and the middles of the two long sides. */
export function polePositions(layout: LevelLayout): readonly (readonly [number, number])[] {
  const { width, height } = layout;
  const o = LIGHTS.outset;
  return [
    [-o, -o],
    [width + o, -o],
    [-o, height + o],
    [width + o, height + o],
    [width / 2, -o],
    [width / 2, height + o],
  ];
}

/** Strand polylines: two back spans (corner to middle pole to corner), both sides, and the diagonal. */
export function strandLines(layout: LevelLayout): Vec3[][] {
  const { width, height } = layout;
  const o = LIGHTS.outset;
  const top = LIGHTS.poleHeight;
  const seg = LIGHTS.segments;
  return [
    catenary([-o, top, LIGHTS.backZ], [width / 2, top, LIGHTS.backZ], LIGHTS.backSag, seg),
    catenary([width / 2, top, LIGHTS.backZ], [width + o, top, LIGHTS.backZ], LIGHTS.backSag, seg),
    catenary([-o, top, -o], [-o, top, height + o], LIGHTS.sideSag, seg),
    catenary([width + o, top, -o], [width + o, top, height + o], LIGHTS.sideSag, seg),
    catenary(
      [-o, LIGHTS.diagonalY, -o],
      [width + o, LIGHTS.diagonalY, height + o],
      LIGHTS.diagonalSag,
      seg,
    ),
  ];
}

/** The poles (capsules) whose feet are on the back or the front row, with the masts lifting two corner poles to the diagonal. */
function poleParts(layout: LevelLayout, front: boolean): PartSpec[] {
  const { poleHeight, poleRadius, diagonalY } = LIGHTS;
  const feet = polePositions(layout).filter(([, z]) => z > 0 === front);
  const parts: PartSpec[] = feet.map(([x, z]) => ({
    shape: {
      kind: "capsule",
      radius: poleRadius,
      length: poleHeight - 2 * poleRadius,
      capSegments: 3,
      radialSegments: 8,
    },
    color: PALETTE.steelDark,
    position: [x, poleHeight / 2, z],
  }));
  const o = LIGHTS.outset;
  const [x, z] = front ? [layout.width + o, layout.height + o] : [-o, -o];
  parts.push({
    shape: {
      kind: "cylinder",
      radiusTop: 0.02,
      radiusBottom: 0.03,
      height: diagonalY - poleHeight,
      radialSegments: 6,
    },
    color: PALETTE.steelDark,
    position: [x, (poleHeight + diagonalY) / 2, z],
  });
  return parts;
}

/** Poles along the back, z = -0.6. */
export function backPoleParts(layout: LevelLayout): PartSpec[] {
  return poleParts(layout, false);
}

/** Poles along the front, z = height + 0.6. */
export function frontPoleParts(layout: LevelLayout): PartSpec[] {
  return poleParts(layout, true);
}

/** The cables: thin tubes along every strand. */
export function cableParts(layout: LevelLayout): PartSpec[] {
  return strandLines(layout).map((line) => ({
    shape: {
      kind: "tube",
      points: line,
      radius: LIGHTS.cableRadius,
      tubularSegments: LIGHTS.segments * 2,
      radialSegments: 4,
    },
    color: PALETTE.ink,
  }));
}

/** Every bulb position of the rig. */
export function bulbPositions(layout: LevelLayout): Vec3[] {
  return strandLines(layout).flatMap((line) => pointsAlong(line, LIGHTS.bulbSpacing));
}

export interface BulbRig {
  readonly mesh: InstancedMesh;
  /** Twinkle at `time` seconds. Allocates nothing. */
  twinkle(time: number): void;
}

function bulbGeometry(kit: RendererKit): BufferGeometry {
  return kit.geometries.get("env:night-market|bulb", () =>
    bakeParts([
      {
        shape: {
          kind: "sphere",
          radius: LIGHTS.bulbRadius,
          widthSegments: 8,
          heightSegments: 6,
        },
        color: PALETTE.white,
      },
    ]),
  );
}

/** One InstancedMesh of bulbs, instance colours cycling BULB_COLORS, twinkling with `twinkle`. */
export function createBulbs(kit: RendererKit, layout: LevelLayout): BulbRig {
  const positions = bulbPositions(layout);
  const mesh = new InstancedMesh(bulbGeometry(kit), kit.materials.unlit, positions.length);
  mesh.name = "env-bulbs";
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  const matrix = new Matrix4();
  const color = new Color();
  const base = new Float32Array(positions.length * 3);
  const phase = new Float32Array(positions.length);
  positions.forEach(([x, y, z], i) => {
    mesh.setMatrixAt(i, matrix.makeTranslation(x, y, z));
    color.set(BULB_COLORS[i % BULB_COLORS.length] ?? PALETTE.glow);
    base[i * 3] = color.r;
    base[i * 3 + 1] = color.g;
    base[i * 3 + 2] = color.b;
    phase[i] = createPrng(i + 1)();
  });
  mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(positions.length * 3), 3);
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingBox();
  mesh.computeBoundingSphere();
  const colors = mesh.instanceColor;
  const twinkle = (time: number): void => {
    const array = colors.array as Float32Array;
    for (let i = 0; i < phase.length; i += 1) {
      const h = phase[i] ?? 0;
      const k = 0.8 + 0.2 * Math.sin(time * (0.5 + 0.7 * h) + 6.28 * h);
      array[i * 3] = (base[i * 3] ?? 0) * k;
      array[i * 3 + 1] = (base[i * 3 + 1] ?? 0) * k;
      array[i * 3 + 2] = (base[i * 3 + 2] ?? 0) * k;
    }
    colors.needsUpdate = true;
  };
  twinkle(kit.time.value);
  return { mesh, twinkle };
}
