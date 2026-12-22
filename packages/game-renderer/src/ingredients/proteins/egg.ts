import type { BufferGeometry } from "three";
import { edgeShade } from "./edge";
import { createPrng, type PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import type { LookBuild } from "../common";
import type { Vec3 } from "../../types";
import { centred, placeGroup, sheet, spread } from "../helpers";

const C = FOOD.egg;
/** The egg standing on its blunt end: radius and height. */
const PROFILE = [
  [0, 0],
  [0.05, 0.007],
  [0.09, 0.03],
  [0.118, 0.075],
  [0.127, 0.125],
  [0.12, 0.18],
  [0.1, 0.235],
  [0.068, 0.285],
  [0.034, 0.313],
  [0, 0.322],
] as const;
/** How far the egg is tipped over from upright. */
const TILT = (52 * Math.PI) / 180;

/** The point of the shell at a height and an angle (degrees, 0 towards +x and 90 towards +z), `lift` above it. */
function onShell(height: number, degrees: number, lift: number): Vec3 {
  const above = PROFILE.findIndex(([, y]) => y >= height);
  const [r1, y1] = PROFILE[above] ?? [0, 0];
  const [r0, y0] = PROFILE[above - 1] ?? [r1, y1 - 1];
  const r = r0 + ((r1 - r0) * (height - y0)) / (y1 - y0) + lift;
  const angle = (degrees * Math.PI) / 180;
  return [r * Math.cos(angle), height, r * Math.sin(angle)];
}

/** An oval of light on the side of the shell that is up once the egg lies down. */
function highlight(): BufferGeometry {
  return sheet(
    spread(6, 1, -1).map((s) =>
      spread(3, -1, 1).map((t) =>
        onShell(0.225 + 0.045 * t * Math.sqrt(1 - s * s), 140 + 15 * s, 0.003),
      ),
    ),
  );
}

/** Raw egg: a plain warm shell lying askew, its pointed end up to the right, with one highlight towards the light. */
export function eggRaw(): LookBuild {
  const shell: PartSpec[] = [
    { shape: { kind: "lathe", points: PROFILE, segments: 20 }, color: C.raw },
    { shape: { kind: "geometry", geometry: highlight() }, color: C.shine },
  ];
  const parts = placeGroup(shell, [0, 0.45, -TILT]);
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

/** Half the length of a boiled half and its radius: an egg shape, blunt at one end and pointed at the other. */
const HALF = { long: 0.15, wide: 0.1, deep: 0.07 } as const;

/** The outline of a cut egg, `share` of its size: long axis along x, the pointed end at +x. */
function eggOutline(share: number, count = 20): [number, number][] {
  return Array.from({ length: count }, (_, i) => {
    const t = (i / count) * Math.PI * 2;
    const taper = 1 - 0.2 * Math.cos(t);
    return [HALF.long * share * Math.cos(t), HALF.wide * share * taper * Math.sin(t)];
  });
}

/** One boiled half lying cut face up: a white bowl with a flat face and a big round yolk towards its blunt end. */
function boiledHalf(): PartSpec[] {
  const rings = [0.02, 0.45, 0.8, 1];
  const outline = eggOutline(1);
  const loop = [...outline, outline[0] ?? [0, 0]];
  const bowl = sheet(
    rings.map((share) =>
      loop.map(([x, z]): Vec3 => [
        x * share,
        HALF.deep * (1 - Math.sqrt(1 - share ** 2)),
        z * share,
      ]),
    ),
  );
  return [
    { shape: { kind: "geometry", geometry: bowl }, color: C.boiledWhite },
    {
      shape: { kind: "extrude", outline, depth: 0.004 },
      color: C.boiledWhite,
      position: [0, HALF.deep - 0.003, 0],
      rotation: [-Math.PI / 2, 0, 0],
    },
    {
      shape: {
        kind: "sphere",
        radius: 0.06,
        widthSegments: 14,
        heightSegments: 4,
        thetaLength: Math.PI / 2,
      },
      color: C.boiledYolk,
      position: [-0.028, HALF.deep, 0],
      scale: [1, 0.35, 1],
    },
  ];
}

/** Boiled egg: two halves side by side, askew, each a white oval with a round yolk. */
export function eggBoiled(): LookBuild {
  const turn = (35 * Math.PI) / 180;
  const parts = [-0.105, 0.105].flatMap((x) =>
    placeGroup(boiledHalf(), [0.12, turn, 0], [x, 0, x * 0.35]),
  );
  return { parts: centred(parts), material: "glossy", layer: "topping", pieces: 2 };
}

/** The crisp edge of the fried white: its sides and bevel take the `crisp` colour. */
export function crispEgg(baked: BufferGeometry): BufferGeometry {
  return edgeShade(C.white, C.crisp)(baked);
}
