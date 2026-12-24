import type { BufferGeometry } from "three";
import { linearRgb, recolor, type PartSpec } from "../../geometry";
import { FOOD, PALETTE } from "../../style/palette";
import type { Vec3 } from "../../types";
import type { LookBuild } from "../common";
import { centred, leafOutline, placeGroup } from "../helpers";
import { ring, skin } from "../skin";

const C = FOOD.shrimp;
/** The curl: radius of the middle line, where the head starts and how far it goes round, in degrees. */
const RADIUS = 0.12;
const START = 42;
const ARC = 222;
const FAN_TURN = 0.5;
const SEGMENTS = 6;
/** Half the thickness of the body at the head and at the tail. */
const BODY_R = 0.064;
const TAIL_R = 0.027;
/** Rings of the body: a multiple of six, for the six segments. */
const RINGS = 36;
/** A shrimp on a dish is this much smaller than one on a counter. */
const TOPPING = 0.82;

export interface ShrimpOptions {
  /** Fewer rings make a lighter model with wider bands, for a shrimp that is a small part of a dish. */
  readonly rings?: number;
  /** false makes a topping: smaller, and without the feelers and the eyes, which are scratches at that size. */
  readonly face?: boolean;
}
const rad = (deg: number): number => (deg * Math.PI) / 180;
const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

/** Half the thickness at fraction f (0 head, 1 tail): fat for the first half, then thinner and thinner. */
const thickness = (f: number): number => BODY_R + (TAIL_R - BODY_R) * f ** 1.5;

/** Middle line at fraction f, seen from above: an arc in xz, `y` high. */
function spine(f: number, y: number): Vec3 {
  const a = rad(START + ARC * f);
  return [RADIUS * Math.cos(a), y, RADIUS * Math.sin(a)];
}

/** Unit direction of travel along the spine (towards the tail) at fraction f. */
function tangent(f: number): Vec3 {
  const a = rad(START + ARC * f);
  return [-Math.sin(a), 0, Math.cos(a)];
}

/** How far a shell stands out at a fraction of its length: it swells and ends in a lip over the band behind it. */
const swell = (v: number): number => 0.9 + 0.17 * Math.sin(Math.PI * Math.min(1, v / 1.05) ** 0.9);

/** The shrimp laid out around the arc centre, then moved so its box is centred; `centre` is where the arc centre ended up. */
function layout(
  cooked: boolean,
  { rings = RINGS, face = true }: ShrimpOptions,
): { parts: PartSpec[]; centre: readonly [number, number] } {
  const body = cooked ? C.cooked : C.raw;
  const band = cooked ? C.cookedStripe : C.band;
  const tail = cooked ? C.cookedTail : C.rawTail;
  const around = face ? 10 : 7;
  const sides = Array.from({ length: around }, (_, k) => rad((360 / around) * (k + 0.5)));
  const up: Vec3 = [0, 1, 0];
  // A loose shrimp lies on the counter from head to tail; a topping keeps its tail up, out of the soup or the roll it is on.
  const height = (f: number): number => (face ? thickness(f) : BODY_R);
  const perSegment = rings / SEGMENTS;
  const shells = Array.from({ length: rings + 1 }, (_, i) => {
    const f = i / rings;
    const v = (i % perSegment) / perSegment;
    return ring(spine(f, height(f)), tangent(f), up, thickness(f) * swell(v), sides);
  });
  // A last ring of one point closes the end of the tail.
  shells.push(ring(spine(1, height(1)), tangent(1), up, 0, sides));
  const neck = spine(0, height(0));
  const back = tangent(0);
  const forward: Vec3 = [-back[0], 0, -back[2]];
  const side: Vec3 = [-forward[2], 0, forward[0]];
  // The head shell, from the tip of the snout to under the first segment.
  const head = (
    [
      [0.112, 0.07, 0],
      [0.09, 0.066, 0.013],
      [0.058, 0.058, 0.035],
      [0.025, 0.056, 0.053],
      [-0.012, 0.056, 0.059],
    ] as const
  ).map(([ahead, y, radius]) =>
    ring(add([neck[0], y, neck[2]], forward, ahead), back, up, radius, sides),
  );
  const parts: PartSpec[] = [
    ...skin(shells, (row) => (row % perSegment === perSegment - 1 ? band : body)),
    ...skin(head, () => (cooked ? C.cookedTail : C.raw)),
  ];
  const at = (ahead: number, out: number, y: number): Vec3 => {
    const p = add(add(neck, forward, ahead), side, out);
    return [p[0], y, p[2]];
  };
  for (const sign of face ? [-1, 1] : []) {
    parts.push(
      {
        shape: {
          kind: "tube",
          points: [
            at(0.085, sign * 0.01, 0.06),
            at(0.12, sign * 0.03, 0.075),
            at(0.14, sign * 0.062, 0.07),
          ],
          radius: 0.007,
          radiusEnd: 0.003,
          tubularSegments: 4,
          radialSegments: 4,
        },
        color: tail,
      },
      {
        shape: { kind: "sphere", radius: 0.015, widthSegments: 8, heightSegments: 6 },
        color: PALETTE.ink,
        position: at(0.05, sign * 0.026, 0.09),
      },
    );
  }
  const end = spine(1, height(1));
  const t = tangent(1);
  for (const swing of [-0.55, 0.55]) {
    const fin: PartSpec = {
      shape: { kind: "extrude", outline: leafOutline(0.105, 0.058, face ? 5 : 4), depth: 0.01 },
      color: tail,
      rotation: [-Math.PI / 2, 0, 0],
      position: [0.045, 0, 0],
    };
    // The fan turns out of the curl, away from the head.
    const yaw = Math.atan2(-t[2], t[0]) + (face ? FAN_TURN : 0.2) + swing;
    parts.push(...placeGroup([fin], [0, yaw, 0], [end[0], end[1] - 0.004, end[2]]));
  }
  const size = face ? 1 : TOPPING;
  const sized = parts.map((part): PartSpec => {
    const [x, y, z] = part.position ?? [0, 0, 0];
    return { ...part, scale: size, position: [x * size, y * size, z * size] };
  });
  const placed = centred(sized);
  const first = placed[0]?.position ?? [0, 0, 0];
  return { parts: placed, centre: [first[0], first[2]] };
}

/**
 * One shrimp model: its parts and the vertex-colour step, from a single layout. Raw and cooked are the same curl of six
 * segments, so that one is known by the other: pale pink with plum bands and a pink tail, or orange with pale bands.
 */
export function shrimpModel(
  cooked: boolean,
  options: ShrimpOptions = {},
): {
  build: () => LookBuild;
  shade: (baked: BufferGeometry) => BufferGeometry;
} {
  const { parts, centre } = layout(cooked, options);
  const body = linearRgb(cooked ? C.cooked : C.raw);
  const tailEnd = linearRgb(cooked ? C.cookedTail : C.rawTail);
  /** Fraction of the length (0 head, 1 tail) for a point, by its angle round the arc centre; above 1 means off the body. */
  const fractionAt = (x: number, z: number): number => {
    const degrees = (Math.atan2(z - centre[1], x - centre[0]) * 180) / Math.PI;
    return ((((degrees - START) % 360) + 360) % 360) / ARC;
  };
  return {
    build: () => ({
      parts,
      material: cooked ? "glossy" : "matte",
      layer: "topping",
      pieces: 1,
    }),
    // The last third of the body shades into the colour of its tail.
    shade: (baked) =>
      recolor(baked, (rgb, [x, , z]) => {
        if (rgb.some((v, k) => Math.abs(v - (body[k] ?? 0)) > 1e-3)) return rgb;
        const f = fractionAt(x, z);
        const t = f > 1 ? 0 : Math.max(0, (f - 0.6) / 0.4) * 0.7;
        const mix = (k: 0 | 1 | 2): number => body[k] + (tailEnd[k] - body[k]) * t;
        return [mix(0), mix(1), mix(2)];
      }),
  };
}
