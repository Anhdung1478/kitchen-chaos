import type { BufferGeometry } from "three";
import { linearRgb, recolor, type PartSpec } from "../../geometry";
import { FOOD, PALETTE } from "../../style/palette";
import type { Vec3 } from "../../types";
import type { LookBuild } from "../common";
import { centred, placeGroup } from "../helpers";

const C = FOOD.shrimp;
const RADIUS = 0.1;
const START = 50;
const ARC = 260;
const BODY_R = 0.045;
const TAIL_R = 0.015;
/** Rings of the body tube: a multiple of six, for the six bands. */
const RINGS = 48;

export interface ShrimpOptions {
  /** Fewer rings make a lighter model with wider bands, for a shrimp that is a small part of a dish. */
  readonly rings?: number;
  /** false leaves out the antennae and the eyes, which are scratches at the size of a topping. A raw one has no eyes. */
  readonly face?: boolean;
}
const rad = (deg: number): number => (deg * Math.PI) / 180;

/** Centre line point at fraction f (0 head, 1 tail): a 260 degree arc in xz that sinks as the body thins. */
function spine(f: number): Vec3 {
  const a = rad(START + ARC * f);
  return [RADIUS * Math.cos(a), BODY_R + (TAIL_R - BODY_R) * f, RADIUS * Math.sin(a)];
}

/** Unit direction of travel along the spine (towards the tail) at fraction f. */
function tangent(f: number): Vec3 {
  const a = rad(START + ARC * f);
  return [-Math.sin(a), 0, Math.cos(a)];
}

const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

/** The shrimp laid out around the arc centre, then moved so its box is centred; `centre` is where the arc centre ended up. */
function layout(
  cooked: boolean,
  { rings = RINGS, face = true }: ShrimpOptions,
): { parts: PartSpec[]; centre: readonly [number, number] } {
  const body = cooked ? C.cooked : C.raw;
  const tail = cooked ? C.cookedTail : C.rawTail;
  const head = spine(0);
  const forward = tangent(0).map((v) => -v) as unknown as Vec3;
  const side: Vec3 = [-forward[2], 0, forward[0]];
  const parts: PartSpec[] = [
    {
      shape: {
        kind: "tube",
        points: Array.from({ length: 6 }, (_, i) => spine(i / 5)),
        radius: BODY_R,
        radiusEnd: TAIL_R,
        tubularSegments: rings,
        radialSegments: 6,
      },
      color: body,
      position: [0, 0, 0],
    },
    {
      shape: { kind: "sphere", radius: BODY_R, widthSegments: 10, heightSegments: 6 },
      color: cooked ? C.cookedTail : C.raw,
      position: head,
    },
  ];
  for (const sign of face ? [-1, 1] : []) {
    const tip = add(add(forward, side, sign * 0.45), [0, 0, 0]);
    const length = Math.hypot(tip[0], tip[2]);
    const direction: Vec3 = [tip[0] / length, 0, tip[2] / length];
    const base = add(add(head, forward, 0.035), [0, 1, 0], 0.02);
    parts.push({
      shape: {
        kind: "tube",
        points: [
          base,
          add(add(base, direction, 0.06), [0, 1, 0], 0.03),
          add(add(base, direction, 0.12), [0, 1, 0], 0.035),
        ],
        radius: 0.004,
        tubularSegments: 4,
        radialSegments: 4,
      },
      color: tail,
    });
    if (!cooked) continue;
    parts.push({
      shape: { kind: "sphere", radius: 0.01, widthSegments: 6, heightSegments: 4 },
      color: PALETTE.ink,
      position: add(add(add(head, forward, 0.03), side, sign * 0.03), [0, 1, 0], 0.028),
    });
  }
  const end = spine(1);
  const t = tangent(1);
  for (const swing of [-0.5, 0.5]) {
    const fin: PartSpec = {
      shape: {
        kind: "extrude",
        outline: [
          [0, -0.022],
          [0.075, 0],
          [0, 0.022],
        ],
        depth: 0.008,
      },
      color: tail,
      rotation: [-Math.PI / 2, 0, 0],
    };
    const yaw = Math.atan2(-t[2], t[0]) + swing;
    parts.push(...placeGroup([fin], [0, yaw, 0], [end[0], end[1] - 0.004, end[2]]));
  }
  const placed = centred(parts);
  const first = placed[0]?.position ?? [0, 0, 0];
  return { parts: placed, centre: [first[0], first[2]] };
}

/**
 * One shrimp model: its parts and the vertex-colour step, from a single layout. Raw and cooked are the same curl, so that
 * one is known by the other: blue-grey with wide dark bands, or orange with narrow pale ones.
 */
export function shrimpModel(
  cooked: boolean,
  options: ShrimpOptions = {},
): {
  build: () => LookBuild;
  shade: (baked: BufferGeometry) => BufferGeometry;
} {
  const { parts, centre } = layout(cooked, options);
  const rings = options.rings ?? RINGS;
  const band = rings / 6;
  /** How much of each sixth its band takes. */
  const wide = cooked ? 1 : Math.round(band * 0.25);
  const [br, bg, bb] = linearRgb(cooked ? C.cooked : C.raw);
  const body = linearRgb(cooked ? C.cooked : C.raw);
  const tailEnd = linearRgb(cooked ? C.cookedTail : C.rawTail);
  const stripe = linearRgb(cooked ? C.cookedStripe : C.band);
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
    // Whole triangles get one colour, so the bands are crisp: the end of every sixth of the tube (six bands).
    // The body also shades towards the colour of its tail.
    shade: (baked) => {
      const pos = baked.getAttribute("position");
      const quadOf = (triangle: number): number => {
        let x = 0;
        let z = 0;
        for (let k = 0; k < 3; k += 1) {
          x += pos.getX(triangle * 3 + k) / 3;
          z += pos.getZ(triangle * 3 + k) / 3;
        }
        return Math.floor(fractionAt(x, z) * rings);
      };
      return recolor(baked, (rgb, [x, , z], i) => {
        const same =
          Math.abs(rgb[0] - br) < 1e-3 &&
          Math.abs(rgb[1] - bg) < 1e-3 &&
          Math.abs(rgb[2] - bb) < 1e-3;
        if (!same) return rgb;
        const quad = quadOf(Math.floor(i / 3));
        if (quad < rings && quad % band >= band - wide) return stripe;
        const t = Math.min(1, Math.max(0, fractionAt(x, z)));
        return [
          body[0] + (tailEnd[0] - body[0]) * t,
          body[1] + (tailEnd[1] - body[1]) * t,
          body[2] + (tailEnd[2] - body[2]) * t,
        ];
      });
    },
  };
}
