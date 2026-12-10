import type { BufferGeometry } from "three";
import { buildShape, createPrng, deform, linearRgb, type PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import { pieces, type LookBuild } from "../common";
import type { Vec3 } from "../../types";
import { centred, recolorBody } from "./shared";

const C = FOOD.potato;
const RADIUS = 0.16;
const SQUASH: Vec3 = [1.25, 0.8, 1.0];
const LOBE_AMPLITUDE = 0.015;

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

/** Whole potato: a lumpy brown ellipsoid (mottled, see `mottlePotato`) with five sunken eyes. */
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
    [0.55, 0.55, 0.62],
    [-0.5, 0.6, 0.6],
    [0.1, 0.85, -0.5],
    [-0.75, 0.3, -0.55],
    [0.8, 0.1, -0.58],
  ];
  for (const raw of eyes) {
    const length = Math.hypot(...raw);
    const direction: Vec3 = [raw[0] / length, raw[1] / length, raw[2] / length];
    const [x, y, z] = surface(direction, shape);
    parts.push({
      shape: { kind: "icosahedron", radius: 0.012, detail: 0 },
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

const SIZE = 0.09;

/** Six cubes on pile6, each with a skin plate on its +x face. `cooked` makes them softer, smaller, golden and glossy. */
export function potatoCubes(cooked: boolean): LookBuild {
  const size = cooked ? SIZE * 0.95 : SIZE;
  /** The plate is smaller than the face so its corners never overhang the rounded cube. */
  const inset = cooked ? 0.04 : 0.02;
  const body = cooked ? C.cooked : C.flesh;
  const skin = cooked ? C.cookedSkin : C.raw;
  const parts = pieces("pile6", () => [
    {
      shape: { kind: "roundedBox", size: [size, size, size], radius: cooked ? 0.03 : 0.015 },
      color: body,
      position: [0, size / 2, 0],
    },
    {
      shape: { kind: "roundedBox", size: [0.012, size - inset, size - inset], radius: 0.004 },
      color: skin,
      position: [size / 2, size / 2, 0],
    },
  ]);
  return {
    parts: centred(parts),
    material: cooked ? "glossy" : "matte",
    layer: "topping",
    pieces: 6,
  };
}
