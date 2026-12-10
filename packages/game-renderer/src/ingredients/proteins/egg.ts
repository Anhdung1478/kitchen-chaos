import type { BufferGeometry } from "three";
import { edgeShade } from "./edge";
import { createPrng, type PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import type { LookBuild } from "../common";
import { centred, placeGroup } from "../produce/shared";

const C = FOOD.egg;
const SCALE = 1.3;
const PROFILE: readonly (readonly [number, number])[] = [
  [0, 0],
  [0.07, 0.01],
  [0.1, 0.05],
  [0.105, 0.1],
  [0.09, 0.16],
  [0.055, 0.205],
  [0, 0.22],
].map(([r, y]) => [(r ?? 0) * SCALE, (y ?? 0) * SCALE] as const);

/** Radius of the egg profile at height y. */
function radiusAt(y: number): number {
  for (let i = 1; i < PROFILE.length; i += 1) {
    const [r0, y0] = PROFILE[i - 1] ?? [0, 0];
    const [r1, y1] = PROFILE[i] ?? [0, 0];
    if (y <= y1) return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
  }
  return 0;
}

/** Raw egg: the tall upright shell with four speckles. */
export function eggRaw(): LookBuild {
  const parts: PartSpec[] = [
    { shape: { kind: "lathe", points: PROFILE, segments: 16 }, color: C.raw },
  ];
  for (const [height, angle] of [
    [0.08, 0.4],
    [0.14, 2.3],
    [0.2, 4.1],
    [0.11, 5.3],
  ] as const) {
    const r = radiusAt(height);
    parts.push({
      shape: { kind: "icosahedron", radius: 0.016, detail: 0 },
      color: C.speckle,
      position: [r * Math.cos(angle) * 0.97, height, r * Math.sin(angle) * 0.97],
    });
  }
  return { parts: centred(parts), material: "matte", layer: "topping", pieces: 1 };
}

/** The wobbly outline of the fried white: 12 points, radius 0.17 to 0.21, from createPrng(21). */
function wobble(): [number, number][] {
  const next = createPrng(21);
  return Array.from({ length: 12 }, (_, i) => {
    const t = (i / 12) * Math.PI * 2;
    const r = 0.17 + next() * 0.04;
    return [r * Math.cos(t), r * Math.sin(t)];
  });
}

/** Fried egg: a flat white with a crisp edge (see `crispEgg`) and a low yolk dome off centre. */
export function eggFried(): LookBuild {
  const parts: PartSpec[] = [
    {
      shape: { kind: "extrude", outline: wobble(), depth: 0.02, bevel: 0.01 },
      color: C.white,
      position: [0, 0.01, 0],
      rotation: [-Math.PI / 2, 0, 0],
    },
    {
      shape: { kind: "sphere", radius: 0.07, widthSegments: 16, heightSegments: 10 },
      color: C.yolk,
      position: [0.02, 0.032, -0.01],
      scale: [1, 0.6, 1],
    },
  ];
  return { parts: centred(parts), material: "glossy", layer: "topping", pieces: 1 };
}

/** One boiled half lying cut face up: a white bowl, the cut disc, a yolk disc and a yolk dome. */
function boiledHalf(): PartSpec[] {
  const top = 0.07;
  return [
    {
      shape: {
        kind: "sphere",
        radius: 1,
        widthSegments: 14,
        heightSegments: 8,
        thetaStart: Math.PI / 2,
        thetaLength: Math.PI / 2,
      },
      color: C.boiledWhite,
      position: [0, top, 0],
      scale: [0.1, 0.07, 0.13],
    },
    {
      shape: { kind: "cylinder", radiusTop: 1, radiusBottom: 1, height: 1, radialSegments: 14 },
      color: C.boiledWhite,
      position: [0, top + 0.001, 0],
      scale: [0.1, 0.002, 0.13],
    },
    {
      shape: {
        kind: "cylinder",
        radiusTop: 0.045,
        radiusBottom: 0.045,
        height: 0.012,
        radialSegments: 12,
      },
      color: C.boiledYolk,
      position: [0, top + 0.008, 0],
    },
    {
      shape: {
        kind: "sphere",
        radius: 0.045,
        widthSegments: 12,
        heightSegments: 5,
        thetaLength: Math.PI / 2,
      },
      color: C.boiledYolk,
      position: [0, top + 0.014, 0],
      scale: [1, 0.6, 1],
    },
  ];
}

/** Boiled egg: two halves side by side, turned 20 degrees, each with a yolk on the cut face. */
export function eggBoiled(): LookBuild {
  const halves = [-0.105, 0.105].flatMap((x) => placeGroup(boiledHalf(), [0, 0, 0], [x, 0, 0]));
  const turned = placeGroup(halves, [0, (20 * Math.PI) / 180, 0]);
  return { parts: centred(turned), material: "glossy", layer: "topping", pieces: 2 };
}

/** The crisp edge of the fried white: its sides and bevel take the `crisp` colour. */
export function crispEgg(baked: BufferGeometry): BufferGeometry {
  return edgeShade(C.white, C.crisp)(baked);
}
