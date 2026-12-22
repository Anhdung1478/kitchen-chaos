import type { BufferGeometry } from "three";
import { buildShape, createPrng, deform, linearRgb, type PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import type { LookBuild } from "../common";
import type { Vec3 } from "../../types";
import { centred, placeGroup, recolorBody, sheet, spread } from "./shared";

const C = FOOD.potato;
const RADIUS = 0.16;
const SQUASH: Vec3 = [1.25, 0.8, 1.0];
const LOBE_AMPLITUDE = 0.02;

interface Lobe {
  axis: Vec3;
  phase: number;
}

/** Three low-frequency lobes: phases from createPrng(11). */
function lobes(): Lobe[] {
  const next = createPrng(11);
  const axes: Vec3[] = [
    [1, 0.3, 0],
    [0, 1, 0.4],
    [0.3, 0, 1],
  ];
  return axes.map((axis) => ({ axis, phase: next() * Math.PI * 2 }));
}

/** A point of the lumpy surface for a unit direction. */
function surface(direction: Vec3, shape: readonly Lobe[]): Vec3 {
  const bump = shape.reduce(
    (sum, lobe) =>
      sum +
      LOBE_AMPLITUDE *
        Math.sin(
          3 *
            (direction[0] * lobe.axis[0] +
              direction[1] * lobe.axis[1] +
              direction[2] * lobe.axis[2]) +
            lobe.phase,
        ),
    0,
  );
  const r = RADIUS + bump;
  return [direction[0] * r * SQUASH[0], direction[1] * r * SQUASH[1], direction[2] * r * SQUASH[2]];
}

/** Whole potato: a lumpy brown ellipsoid (mottled, see `mottlePotato`) with three dark eyes on the side one sees. */
export function potatoRaw(): LookBuild {
  const shape = lobes();
  const body = deform(
    buildShape({ kind: "sphere", radius: 1, widthSegments: 16, heightSegments: 12 }),
    ([x, y, z]) => surface([x, y, z], shape),
  );
  const parts: PartSpec[] = [
    { shape: { kind: "geometry", geometry: body }, color: C.raw, position: [0, 0.13, 0] },
  ];
  const eyes: Vec3[] = [
    [0.62, 0.62, 0.3],
    [-0.62, 0.75, 0.1],
    [-0.05, 0.5, 0.85],
  ];
  for (const raw of eyes) {
    const length = Math.hypot(...raw);
    const direction: Vec3 = [raw[0] / length, raw[1] / length, raw[2] / length];
    const [x, y, z] = surface(direction, shape);
    parts.push({
      shape: { kind: "icosahedron", radius: 0.021, detail: 0 },
      color: C.eye,
      position: [x, 0.13 + y, z],
    });
  }
  return { parts: centred(parts), material: "matte", layer: "topping", pieces: 1 };
}

/** Value noise on a lattice filled from createPrng(12). */
function noise(): (x: number, y: number, z: number) => number {
  const next = createPrng(12);
  const size = 6;
  const lattice = Array.from({ length: size ** 3 }, () => next());
  const at = (i: number, j: number, k: number): number =>
    lattice[
      (((i % size) + size) % size) * size * size +
        (((j % size) + size) % size) * size +
        (((k % size) + size) % size)
    ] ?? 0;
  const smooth = (t: number): number => t * t * (3 - 2 * t);
  return (x, y, z) => {
    const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
    const [fx, fy, fz] = [smooth(x - i), smooth(y - j), smooth(z - k)];
    const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
    const plane = (dk: number): number =>
      lerp(
        lerp(at(i, j, k + dk), at(i + 1, j, k + dk), fx),
        lerp(at(i, j + 1, k + dk), at(i + 1, j + 1, k + dk), fx),
        fy,
      );
    return lerp(plane(0), plane(1), fz);
  };
}

/** Mixes the skin colour with the darker mottle by value noise. */
export function mottlePotato(baked: BufferGeometry): BufferGeometry {
  const value = noise();
  const [rr, rg, rb] = linearRgb(C.raw);
  const [mr, mg, mb] = linearRgb(C.mottle);
  return recolorBody(baked, C.raw, ([x, y, z]) => {
    const t = value(x * 18 + 3, y * 18 + 3, z * 18 + 3);
    return [rr + (mr - rr) * t, rg + (mg - rg) * t, rb + (mb - rb) * t];
  });
}

const rad = (deg: number): number => (deg * Math.PI) / 180;

/** The uncut end of the potato, lying along x with its cut face towards +x: lumpy skin with dark eyes, pale flesh. */
function skinEnd(cooked: boolean): PartSpec[] {
  const [flesh, skin] = cooked ? [C.cooked, C.cookedSkin] : [C.flesh, C.raw];
  // Half its length, its radius, and where it is cut: 0 is the middle, 1 the far end.
  const [half, radius, cut] = [0.149, 0.115, 0.35];
  const shape = lobes();
  /** `t` runs from the round end (0) to the cut (1), `share` from the axis to the skin. */
  const at = (t: number, angle: number, share: number): Vec3 => {
    const along = -1 + (1 + cut) * t;
    const a = rad(angle);
    const bump =
      1 +
      0.07 *
        shape.reduce((sum, lobe, i) => sum + Math.sin((i + 1) * a + 2.4 * along + lobe.phase), 0);
    const r = radius * share * Math.sqrt(1 - along ** 2) * bump;
    return [along * half, r * Math.sin(a), 1.1 * r * Math.cos(a)];
  };
  const around = spread(16, 0, 360);
  const face = (share: number, lift: number): PartSpec["shape"] => ({
    kind: "geometry",
    geometry: sheet(
      [share, 0.001].map((s) =>
        around.map((angle): Vec3 => {
          const [x, y, z] = at(1, angle, s);
          return [x + lift, y, z];
        }),
      ),
    ),
  });
  return [
    {
      shape: {
        kind: "geometry",
        geometry: sheet(
          [0.002, 0.05, 0.16, 0.32, 0.55, 0.8, 1].map((t) => around.map((a) => at(t, a, 1))),
        ),
      },
      color: skin,
    },
    { shape: face(1, 0), color: skin },
    { shape: face(0.86, 0.004), color: flesh },
    ...(
      [
        [0.35, 70],
        [0.62, 105],
        [0.68, 48],
      ] as const
    ).map(([t, angle]): PartSpec => ({
      shape: { kind: "icosahedron", radius: 0.017, detail: 0 },
      color: C.eye,
      position: at(t, angle, 0.98),
      scale: [1, 0.6, 1],
    })),
  ];
}

/** The cubes in front of the uncut end: x, z and turn in degrees. */
const CUBES = [
  [-0.165, 0.07, 24],
  [-0.035, 0.15, -12],
  [0.105, 0.115, 20],
  [0.17, -0.02, 40],
] as const;
const CUBE = 0.105;

/**
 * A potato cut up: its uncut end at the back, brown with dark eyes, and four pale cubes in front with a strip of skin.
 * Cooked the flesh is a deep yellow and glossy.
 */
export function potatoCubes(cooked: boolean): LookBuild {
  const [flesh, skin] = cooked ? [C.cooked, C.cookedSkin] : [C.flesh, C.raw];
  const parts = [
    ...placeGroup(skinEnd(cooked), [0, rad(-44), rad(20)], [-0.03, 0.115, -0.09]),
    ...CUBES.flatMap(([x, z, turn]) =>
      placeGroup(
        [
          {
            shape: {
              kind: "roundedBox",
              size: [CUBE, CUBE * 0.9, CUBE],
              radius: cooked ? 0.024 : 0.012,
            },
            color: flesh,
            position: [0, CUBE * 0.45, 0],
          },
          {
            shape: { kind: "roundedBox", size: [0.014, CUBE * 0.7, CUBE * 0.8], radius: 0.005 },
            color: skin,
            position: [CUBE / 2, CUBE * 0.45, 0],
          },
        ],
        [0, rad(turn), 0],
        [x, 0, z],
      ),
    ),
  ];
  return {
    parts: centred(parts),
    material: cooked ? "glossy" : "matte",
    layer: "topping",
    pieces: 5,
  };
}
