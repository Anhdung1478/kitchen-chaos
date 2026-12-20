import { buildShape, deform, type PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import { PIECE_LAYOUTS } from "../../style/proportions";
import { pieces } from "../common";
import type { LookBuild } from "../common";
import { centred } from "./shared";

const C = FOOD.lettuce;
const rad = (deg: number): number => (deg * Math.PI) / 180;

const LEAF_RADIUS = 0.17;
const PHI = 1.6;
const THETA = 1.9;
/** The patch is centred on the +x direction: three.js sweeps phi as x = -cos(phi), so the middle is phi = pi. */
const PHI_START = Math.PI - PHI / 2;
const PUSH = 0.03;
const LIFT = 0.06;
const RIM_BAND = 0.04;
const RIM_AMPLITUDE = 0.015;

/** One cupped leaf: a sphere patch whose lower rim is rippled. */
function leafGeometry() {
  const patch = buildShape({
    kind: "sphere",
    radius: LEAF_RADIUS,
    widthSegments: 12,
    heightSegments: 6,
    phiStart: PHI_START,
    phiLength: PHI,
    thetaStart: 0,
    thetaLength: THETA,
  });
  patch.computeBoundingBox();
  const lowest = patch.boundingBox?.min.y ?? 0;
  return deform(patch, ([x, y, z]) => {
    const wave = y - lowest < RIM_BAND ? RIM_AMPLITUDE * Math.sin(12 * Math.atan2(z, x)) : 0;
    return [x, y + wave, z];
  });
}

/** Whole lettuce head: six overlapping cupped leaves round a pale core, light at the heart and green at the top. */
export function lettuceRaw(): LookBuild {
  const geometry = leafGeometry();
  const parts: PartSpec[] = [];
  for (let k = 0; k < 6; k += 1) {
    const yaw = rad(60 * k);
    parts.push({
      shape: { kind: "geometry", geometry },
      color: C.raw,
      gradient: { axis: "y", from: C.inner, to: C.raw },
      position: [PUSH * Math.cos(yaw), LIFT, -PUSH * Math.sin(yaw)],
      rotation: [0, yaw, 0],
    });
  }
  // A green cap just under the leaf shell closes the gap where the six leaf tips meet at the top.
  parts.push({
    shape: { kind: "sphere", radius: LEAF_RADIUS - 0.005, widthSegments: 8, heightSegments: 5 },
    color: C.raw,
    position: [0, LIFT, 0],
  });
  parts.push({
    shape: { kind: "sphere", radius: 0.1, widthSegments: 8, heightSegments: 6 },
    color: C.inner,
    position: [0, LIFT, 0],
  });
  return { parts: centred(parts), material: "matte", layer: "topping", pieces: 1 };
}

const SHRED_COLOURS = [C.raw, C.inner, C.rib] as const;

function shredOutline(): [number, number][] {
  const top: [number, number][] = [];
  const bottom: [number, number][] = [];
  for (let i = 0; i <= 12; i += 1) {
    const x = -0.08 + (0.16 * i) / 12;
    top.push([x, 0.042]);
    bottom.push([x, -0.042]);
  }
  return [...bottom, ...top.reverse()];
}

/** Seven wavy shreds: six on pile6 and one more on top. */
export function lettuceChopped(): LookBuild {
  const shred = (colour: number): PartSpec => {
    const strip = buildShape({ kind: "extrude", outline: shredOutline(), depth: 0.012 });
    const bent = deform(strip, ([x, y, z]) => [x, y, z + 0.02 * Math.sin(x * 30)]);
    return {
      shape: { kind: "geometry", geometry: bent },
      color: colour,
      rotation: [Math.PI / 2, 0, 0],
      position: [0, 0.03, 0],
    };
  };
  const parts = pieces("pile6", (i) => [
    { ...shred(SHRED_COLOURS[i % 3] ?? C.raw), position: [0, 0.028 + (i % 2) * 0.006, 0] },
  ]);
  const last = PIECE_LAYOUTS.pile6.length;
  parts.push({
    ...shred(SHRED_COLOURS[last % 3] ?? C.raw),
    position: [0.01, 0.1, 0.0],
    rotation: [Math.PI / 2, 0.4, 0],
  });
  return { parts: centred(parts), material: "matte", layer: "topping", pieces: 7 };
}
