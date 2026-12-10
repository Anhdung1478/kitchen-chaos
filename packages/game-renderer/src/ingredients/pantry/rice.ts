import type { BufferGeometry } from "three";
import { buildShape, createPrng, deform, type PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import type { LookBuild } from "../common";
import { centred } from "../helpers";

const C = FOOD.rice;

/** The brief's sack profile (radius, height). */
const SACK = [
  [0, 0],
  [0.15, 0.01],
  [0.175, 0.08],
  [0.16, 0.2],
  [0.12, 0.26],
  [0.13, 0.29],
] as const;

/**
 * Moves every vertex of a sphere piece along its radius by a random amount in [-amount, amount] and squashes it in y.
 * Vertices at the same place (the seam of the sphere) get the same push, so the surface stays closed.
 */
function lumpy(
  geometry: BufferGeometry,
  seed: number,
  amount: number,
  squash: number,
): BufferGeometry {
  const next = createPrng(seed);
  const pushes = new Map<string, number>();
  return deform(geometry, ([x, y, z]) => {
    const id = `${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)}`;
    let push = pushes.get(id);
    if (push === undefined) {
      push = (next() * 2 - 1) * amount;
      pushes.set(id, push);
    }
    const length = Math.hypot(x, y, z) || 1;
    const k = 1 + push / length;
    return [x * k, y * k * squash, z * k];
  });
}

/** A tall sack (a lathe, a rolled rim, a red tie band) with a grain mound filling the open top. Height about 0.33. */
export function riceSack(): LookBuild {
  const mound = lumpy(
    buildShape({
      kind: "sphere",
      radius: 0.12,
      widthSegments: 16,
      heightSegments: 6,
      thetaLength: Math.PI / 2,
    }),
    31,
    0.006,
    0.35,
  );
  const parts: PartSpec[] = [
    { shape: { kind: "lathe", points: SACK, segments: 20 }, color: C.raw },
    {
      shape: { kind: "torus", radius: 0.125, tube: 0.02, radialSegments: 6, tubularSegments: 20 },
      color: C.rim,
      position: [0, 0.28, 0],
      rotation: [Math.PI / 2, 0, 0],
    },
    {
      shape: { kind: "torus", radius: 0.155, tube: 0.015, radialSegments: 5, tubularSegments: 20 },
      color: C.band,
      position: [0, 0.2, 0],
      rotation: [Math.PI / 2, 0, 0],
    },
    { shape: { kind: "geometry", geometry: mound }, color: C.grain, position: [0, 0.285, 0] },
  ];
  return { parts: centred(parts), material: "matte", layer: "topping", pieces: 1 };
}

/** Cooked rice: a low glossy dome (upper half of a 0.17 sphere squashed to 0.65), which is what the base layer shows. */
export function riceMound(): LookBuild {
  const dome = lumpy(
    buildShape({
      kind: "sphere",
      radius: 0.17,
      widthSegments: 20,
      heightSegments: 8,
      thetaLength: Math.PI / 2,
    }),
    32,
    0.008,
    0.65,
  );
  return {
    parts: centred([{ shape: { kind: "geometry", geometry: dome }, color: C.cooked }]),
    material: "glossy",
    layer: "base",
    pieces: 1,
  };
}
