import type { BufferGeometry } from "three";
import { linearRgb, type PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import { pieces } from "../common";
import type { LookBuild } from "../common";
import { centred, recolorBody } from "./shared";

const C = FOOD.onion;
const rad = (deg: number): number => (deg * Math.PI) / 180;

/** The brief's teardrop. */
const PROFILE = [
  [0, 0],
  [0.1, 0.03],
  [0.15, 0.1],
  [0.14, 0.18],
  [0.08, 0.26],
  [0.02, 0.31],
  [0, 0.32],
] as const;
/** The root tuft is 0.036 long; the body is raised so that it rests on y 0. */
const BODY_Y = 0.034;

/** Whole red onion, upright: a purple teardrop, a tan tip and a tuft of pale roots. */
export function onionRaw(): LookBuild {
  const parts: PartSpec[] = [
    {
      shape: { kind: "lathe", points: PROFILE, segments: 16 },
      color: C.raw,
      position: [0, BODY_Y, 0],
    },
    {
      shape: {
        kind: "cylinder",
        radiusTop: 0.002,
        radiusBottom: 0.02,
        height: 0.06,
        radialSegments: 8,
      },
      color: C.tip,
      position: [0, BODY_Y + 0.32, 0],
    },
  ];
  for (let i = 0; i < 5; i += 1) {
    const a = rad(72 * i + 15);
    parts.push({
      shape: { kind: "capsule", radius: 0.004, length: 0.03, capSegments: 2, radialSegments: 4 },
      color: C.root,
      position: [0.012 * Math.cos(a), 0.019, 0.012 * Math.sin(a)],
      rotation: [0.25 * Math.sin(a), 0, -0.25 * Math.cos(a)],
    });
  }
  return { parts: centred(parts), material: "matte", layer: "topping", pieces: 1 };
}

/** Lighter streaks running pole to pole wherever cos(6 * angle) > 0.5. */
export function streakOnion(baked: BufferGeometry): BufferGeometry {
  return recolorBody(baked, C.raw, ([x, , z]) =>
    Math.cos(6 * Math.atan2(z, x)) > 0.5 ? linearRgb(C.streak) : linearRgb(C.raw),
  );
}

const ARC_RADII = [0.07, 0.078, 0.086, 0.094, 0.102, 0.11] as const;
const TUBE = 0.018;
/** A half ring lying flat, built as two half tubes so the outer half can be purple and the inner half pale. */
function halfRing(radius: number): PartSpec[] {
  const half = (from: number, to: number): [number, number][] =>
    Array.from({ length: 5 }, (_, k) => {
      const a = rad(from + ((to - from) * k) / 4);
      return [radius + TUBE * Math.cos(a), TUBE * Math.sin(a)];
    });
  return [
    {
      shape: { kind: "lathe", points: half(-90, 90), segments: 8, phiLength: Math.PI },
      color: C.raw,
    },
    {
      shape: { kind: "lathe", points: half(90, 270), segments: 8, phiLength: Math.PI },
      color: C.flesh,
    },
  ];
}

/** Six half-ring arcs and four dice, on fan6 (the dice sit in the hollow of four of the arcs). */
export function onionChopped(): LookBuild {
  const arcs = pieces("fan6", (i) => {
    const ring = halfRing(ARC_RADII[i % ARC_RADII.length] ?? 0.09);
    return ring.map((part) => ({ ...part, position: [0, TUBE + i * 0.003, 0] as const }));
  });
  const dice = pieces("fan6", (i) =>
    [1, 2, 3, 4].includes(i)
      ? [
          {
            shape: { kind: "roundedBox", size: [0.04, 0.04, 0.04], radius: 0.01 },
            color: C.flesh,
            position: [0, 0.02, 0.03],
          } satisfies PartSpec,
        ]
      : [],
  );
  return { parts: centred([...arcs, ...dice]), material: "matte", layer: "topping", pieces: 10 };
}
