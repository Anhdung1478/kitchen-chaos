import type { BufferGeometry } from "three";
import { linearRgb, recolor, type PartSpec } from "../../geometry";
import { FOOD, PALETTE } from "../../style/palette";
import type { Vec3 } from "../../types";
import type { LookBuild } from "../common";
import { centred, leafOutline, placeGroup } from "../helpers";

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
  /** false leaves out the antennae and the eyes, which are scratches at the size of a topping. */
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
function layout({ rings = RINGS, face = true }: ShrimpOptions): {
  parts: PartSpec[];
  centre: readonly [number, number];
} {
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
      color: C.cooked,
      position: [0, 0, 0],
    },
    {
      shape: { kind: "sphere", radius: BODY_R, widthSegments: 10, heightSegments: 6 },
      color: C.cookedTail,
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
      color: C.cookedTail,
    });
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
      color: C.cookedTail,
      rotation: [-Math.PI / 2, 0, 0],
    };
    const yaw = Math.atan2(-t[2], t[0]) + swing;
    parts.push(...placeGroup([fin], [0, yaw, 0], [end[0], end[1] - 0.004, end[2]]));
  }
  const placed = centred(parts);
  const first = placed[0]?.position ?? [0, 0, 0];
  return { parts: placed, centre: [first[0], first[2]] };
}

/** The cooked shrimp: its parts and the vertex-colour step, from a single layout. */
export function shrimpModel(options: ShrimpOptions = {}): {
  build: () => LookBuild;
  shade: (baked: BufferGeometry) => BufferGeometry;
} {
  const { parts, centre } = layout(options);
  const rings = options.rings ?? RINGS;
  const band = rings / 6;
  const [br, bg, bb] = linearRgb(C.cooked);
  const body = linearRgb(C.cooked);
  const tailEnd = linearRgb(C.cookedTail);
  const stripe = linearRgb(C.cookedStripe);
  /** Fraction of the length (0 head, 1 tail) for a point, by its angle round the arc centre; above 1 means off the body. */
  const fractionAt = (x: number, z: number): number => {
    const degrees = (Math.atan2(z - centre[1], x - centre[0]) * 180) / Math.PI;
    return ((((degrees - START) % 360) + 360) % 360) / ARC;
  };
  return {
    build: () => ({
      parts,
      material: "glossy",
      layer: "topping",
      pieces: 1,
    }),
    // Whole triangles get one colour, so the bands are crisp: the last tube quad of every sixth (six bands).
    // The body also shades from `cooked` at the head towards `cookedTail`.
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
        if (quad < rings && quad % band === band - 1) return stripe;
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

/** The raw shrimp's curl: larger and thicker than the cooked one, from its head at the front right round to the tail. */
const RAW = { radius: 0.112, start: 66, arc: 206, thick: 0.068, thin: 0.03, segments: 7 } as const;

/** Raw shrimp: a plump grey-blue body of seven overlapping shells, a head with a beak, black eyes and whiskers, pink legs and a pink tail fan. */
export function shrimpRaw(): LookBuild {
  const { radius, start, arc, thick, thin, segments } = RAW;
  const girth = (f: number): number => thick + (thin - thick) * f ** 1.4;
  const at = (f: number, out = 0, y = 0): Vec3 => {
    const a = rad(start + arc * f);
    return [(radius + out) * Math.cos(a), 0.068 + y, (radius + out) * Math.sin(a)];
  };
  /** The way the body runs at `f`, towards the tail, as a turn about the vertical that +x takes. */
  const yaw = (f: number): number => -rad(start + arc * f + 90);
  const parts: PartSpec[] = [];
  for (let i = 0; i < segments; i += 1) {
    const [from, to] = [i / segments, (i + 1.25) / segments];
    // Each shell is wide at its front and slips under the one before it; two colours take turns.
    parts.push({
      shape: {
        kind: "tube",
        points: [at(from), at((from + to) / 2), at(Math.min(1.02, to))],
        radius: girth(from) * 1.1,
        radiusEnd: girth(to) * 0.86,
        tubularSegments: 4,
        radialSegments: 9,
      },
      color: i % 2 === 0 ? C.raw : C.band,
    });
  }
  // The head: a long shield with a beak, its eyes standing out of it.
  parts.push(
    ...placeGroup(
      [
        {
          shape: { kind: "sphere", radius: 0.074, widthSegments: 12, heightSegments: 8 },
          color: C.raw,
          scale: [1.25, 1, 0.98],
        },
        {
          shape: {
            kind: "cylinder",
            radiusTop: 0.002,
            radiusBottom: 0.026,
            height: 0.09,
            radialSegments: 5,
          },
          color: C.rawTail,
          position: [-0.115, 0.028, 0],
          rotation: [0, 0, rad(78)],
        },
        ...[-1, 1].flatMap((side): PartSpec[] => [
          {
            shape: { kind: "sphere", radius: 0.021, widthSegments: 8, heightSegments: 6 },
            color: PALETTE.ink,
            position: [-0.062, 0.048, side * 0.045],
          },
          {
            shape: {
              kind: "tube",
              points: [
                [-0.08, 0, side * 0.025],
                [-0.13, 0.02, side * 0.05],
                [-0.13, 0.03, side * 0.11],
                [-0.06, 0.02, side * 0.15],
              ],
              radius: 0.0075,
              radiusEnd: 0.004,
              tubularSegments: 8,
              radialSegments: 4,
            },
            color: C.rawTail,
          },
        ]),
      ],
      [0, yaw(0), 0],
      at(-0.05, 0, 0.006),
    ),
  );
  for (const f of [0.14, 0.28, 0.42, 0.56]) {
    parts.push({
      shape: { kind: "capsule", radius: 0.01, length: 0.045, capSegments: 1, radialSegments: 5 },
      color: C.rawTail,
      position: at(f, -girth(f) - 0.012, -0.03),
      rotation: [0, -rad(start + arc * f), Math.PI / 2],
    });
  }
  for (const swing of [-0.62, 0, 0.62]) {
    parts.push(
      ...placeGroup(
        [
          {
            shape: { kind: "extrude", outline: leafOutline(0.12, 0.062, 4), depth: 0.012 },
            color: C.rawTail,
            position: [0.055, 0, 0],
            rotation: [-Math.PI / 2, 0, 0],
          },
        ],
        [0, yaw(1) + swing, 0],
        at(1, 0, swing === 0 ? 0.004 : -0.004),
      ),
    );
  }
  return { parts: centred(parts), material: "matte", layer: "topping", pieces: 1 };
}
