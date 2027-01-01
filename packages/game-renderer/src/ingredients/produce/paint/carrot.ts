import { BufferGeometry, Float32BufferAttribute } from "three";
import {
  add,
  bothSides,
  cross,
  curve,
  lerp,
  merge,
  mix,
  mul,
  noise,
  paint,
  place,
  ramp,
  revolve,
  ribbon,
  smooth,
  span,
  surface,
  trace,
  tube,
  unit,
  tones,
  type Rgb,
  type V3,
} from "../../../paint";
import { laid } from "./shared";
import { CARROT_PAINT, BOILED_PAINT } from "../../../style/paint-produce";

export const CARROT = tones(CARROT_PAINT);

const LENGTH = 0.345;
/** The radius along the carrot: shoulder at 0, root tip at 1. */
const RADIUS = [
  [0, 0],
  [0.012, 0.034],
  [0.05, 0.064],
  [0.13, 0.076],
  [0.32, 0.071],
  [0.58, 0.058],
  [0.8, 0.041],
  [0.93, 0.024],
  [1, 0],
] as const;

/** How much thicker than the cut pieces the whole root is: it fills its square of counter. */
const WHOLE = 1.3;

/** The root `fat` times as thick: its middle line (it lies on the ground along its whole length, bent a little) and its skin. */
function form(fat: number): { centre: (u: number) => V3; skin: (u: number, a: number) => number } {
  const radiusAt = (u: number): number => Math.max(0, curve(RADIUS, u)) * fat;
  const centre = (u: number): V3 => [
    (u - 0.5) * LENGTH,
    lerp(0.076 * fat, radiusAt(Math.min(u, 0.97)), smooth(0.1, 0.5, u)),
    0.014 * Math.sin(u * 3.4 + 0.4),
  ];
  const skin = (u: number, a: number): number =>
    radiusAt(u) * (1 + 0.1 * (noise([Math.cos(a) * 1.3, Math.sin(a) * 1.3, u * 5], 1, 7) - 0.5));
  return { centre, skin };
}

function skinColour(u: number, angle: number, p: V3): Rgb {
  const along = ramp(
    [
      [0, CARROT.crown],
      [0.05, CARROT.deep],
      [0.22, CARROT.body],
      [0.7, CARROT.light],
      [1, CARROT.tip],
    ],
    u,
  );
  const mottled = mix(along, CARROT.deep, 0.35 * smooth(0.45, 0.8, noise(p, 22, 3)));
  // A soft streak of light along the shoulder that faces the player (angle 0 is the top, negative the front).
  const a = Math.atan2(Math.sin(angle + 0.55), Math.cos(angle + 0.55));
  const streak = Math.exp(-((a / 0.42) ** 2)) * smooth(0.02, 0.2, u) * smooth(0.95, 0.5, u);
  return mix(mottled, CARROT.streak, 0.5 * streak);
}

/** A length of the carrot from `from` to `to` along it; a cut end shows the flesh. */
function body(
  from: number,
  to: number,
  rows: number,
  cut: { start?: boolean; end?: boolean },
  around = 14,
  fat = 1,
) {
  const { centre, skin } = form(fat);
  const us = span(rows, from, to).map((u) => {
    // Rows close together at the shoulder and the tip, where the outline turns quickly.
    const t = (u - from) / (to - from);
    const eased = from === 0 ? t ** 1.5 : t;
    return from + (to - from) * (to === 1 ? 1 - (1 - eased) ** 1.35 : eased);
  });
  const { fn, geometry } = tube(centre, skin, us, around);
  paint(geometry, (p, _n, [u, a]) => skinColour(u, a, p));
  const parts: BufferGeometry[] = [geometry];
  const face = (at: number, forward: boolean): BufferGeometry => {
    const fs = forward ? FACE_ROWS : [...FACE_ROWS].reverse();
    const g = surface((f, v) => mixV(centre(at), fn(at, v), f), fs, span(around, 0, Math.PI * 2), {
      wrap: true,
    });
    return paint(g, (p, n, [f, v]) => faceColour(f, v));
  };
  if (cut.start) parts.push(face(from, false));
  if (cut.end) parts.push(face(to, true));
  return { fn, parts };
}

const mixV = (a: V3, b: V3, t: number): V3 => add(a, mul(add(b, mul(a, -1)), t));
const FACE_ROWS = [1, 0.9, 0.5, 0.4, 0.28, 0];

/** The cut face at `f` from the middle (0) to the skin (1): a pale heart, a darker ring round it, rays in the flesh. */
function faceColour(f: number, angle: number): Rgb {
  const ray = 0.5 + 0.5 * Math.sin(angle * 7);
  const flesh = mix(CARROT.flesh, CARROT.fleshLight, ray * 0.7);
  return ramp(
    [
      [0, CARROT.heart],
      [0.28, CARROT.core],
      [0.4, CARROT.coreEdge],
      [0.5, flesh],
      [0.9, mix(CARROT.flesh, CARROT.ring, 0.35)],
      [1, CARROT.ring],
    ],
    f,
  );
}

/**
 * One frond of carrot green from the origin along `yaw` (0 = towards -x): a pale stalk that arches up by `arch`,
 * with pairs of pointed leaflets along it and one at its end.
 */
function frond(
  yaw: number,
  length: number,
  arch: number,
  width: number,
  pairs = 3,
): BufferGeometry {
  const d: V3 = [-Math.cos(yaw), 0, Math.sin(yaw)];
  const side = cross([0, 1, 0], d);
  const at = (s: number): V3 =>
    add(add(mul(d, length * s), mul(side, 0.012 * Math.sin(s * 3 + yaw * 3))), [
      0,
      arch * Math.sin(Math.PI * s * 0.8),
      0,
    ]);
  const up: V3 = [0, 1, 0];
  const stalk = ribbon(
    span(5).map((s) => ({ p: at(s * 0.92), n: up })),
    (s) => 0.008 * (1 - 0.6 * s),
    (s) => mix(CARROT.stalk, CARROT.leaf, s),
    0,
  );
  // A leaflet: a pointed oval from `from` towards `to`, a pale rib down its middle, rolled a little about its length.
  const position: number[] = [];
  const normal: number[] = [];
  const color: number[] = [];
  const leaflet = (
    from: V3,
    along: V3,
    long: number,
    wide: number,
    roll: number,
    tone: number,
  ): void => {
    const across = unit(cross(up, along));
    const tilt = add(mul(across, Math.cos(roll)), mul(up, Math.sin(roll)));
    const n = unit(cross(along, tilt));
    const middle = add(from, mul(along, long * 0.45));
    const rim: V3[] = [
      from,
      add(add(from, mul(along, long * 0.38)), mul(tilt, wide)),
      add(add(from, mul(along, long)), [0, -0.006, 0]),
      add(add(from, mul(along, long * 0.38)), mul(tilt, -wide)),
    ];
    const dark = mix(CARROT.leafDark, CARROT.leaf, tone);
    const tip = mix(CARROT.leaf, CARROT.leafTip, tone);
    const colours: Rgb[] = [CARROT.stalk, dark, tip, dark];
    for (let k = 0; k < 4; k += 1) {
      const corners: [V3, Rgb][] = [
        [middle, mix(CARROT.rib, tip, 0.45)],
        [rim[(k + 1) % 4] as V3, colours[(k + 1) % 4] as Rgb],
        [rim[k] as V3, colours[k] as Rgb],
      ];
      for (const [q, col] of corners) {
        position.push(q[0], q[1], q[2]);
        normal.push(n[0], n[1], n[2]);
        color.push(col[0], col[1], col[2]);
      }
    }
  };
  for (let k = 0; k < pairs; k += 1) {
    const s = 0.3 + (0.52 * k) / Math.max(1, pairs - 1);
    const size = 1 - 0.18 * k;
    for (const hand of [-1, 1]) {
      const along = unit(add(mul(d, 0.75), mul(side, hand * 0.8)));
      leaflet(
        at(s),
        along,
        width * 1.5 * size,
        width * 0.5 * size,
        hand * 0.35,
        (k + (hand > 0 ? 0.5 : 0)) / pairs,
      );
    }
  }
  leaflet(at(0.9), unit(add(d, [0, -0.1, 0])), width * 1.6, width * 0.55, 0.1, 1);
  const leaves = new BufferGeometry();
  leaves.setAttribute("position", new Float32BufferAttribute(position, 3));
  leaves.setAttribute("normal", new Float32BufferAttribute(normal, 3));
  leaves.setAttribute("color", new Float32BufferAttribute(color, 3));
  leaves.setAttribute(
    "uv",
    new Float32BufferAttribute(new Float32Array((position.length / 3) * 2), 2),
  );
  return bothSides(merge([stalk, leaves]), 0.8);
}

/** The tuft of greens of a carrot whose crown is at `at`: a full fan for the whole root, three fronds for the cut stub. */
function tuft(at: V3, scale = 1, full = true): BufferGeometry {
  const fronds = full
    ? [
        frond(-1.25, 0.1 * scale, 0.03, 0.046),
        frond(-0.68, 0.112 * scale, 0.065, 0.05),
        frond(-0.22, 0.082 * scale, 0.115, 0.046),
        frond(0.1, 0.094 * scale, 0.085, 0.048),
        frond(0.5, 0.084 * scale, 0.12, 0.046),
        frond(0.82, 0.112 * scale, 0.06, 0.05),
        frond(1.3, 0.098 * scale, 0.025, 0.046),
      ]
    : [
        frond(-0.75, 0.12 * scale, 0.03, 0.034, 2),
        frond(-0.05, 0.14 * scale, 0.05, 0.038, 2),
        frond(0.7, 0.12 * scale, 0.03, 0.034, 2),
      ];
  return place(merge(fronds), { position: at });
}

/** Whole carrot: a thick root along x, thick end to the left, a full tuft of greens fanned out behind the crown. */
export function carrotRaw(): BufferGeometry {
  const { fn, parts } = body(0, 1, 16, {}, 12, WHOLE);
  // Growth rings: a few bold dark arcs across the root, each of its own length. Angle 0 is the top, negative the front.
  const rings: [number, number, number][] = [
    [0.15, -2.0, 0.3],
    [0.29, -1.1, 0.9],
    [0.43, -2.1, 0.1],
    [0.57, -1.2, 0.8],
    [0.71, -2.0, 0.2],
    [0.84, -1.3, 0.6],
  ];
  for (const [u, a0, a1] of rings) {
    parts.push(
      ribbon(
        trace(fn, [u, a0], [u + 0.02, a1], 8, { bend: (s) => [0.014 * Math.sin(Math.PI * s), 0] }),
        (s) => 0.0125 * Math.sin(Math.PI * s) ** 0.6,
        (s) => mix(CARROT.groove, CARROT.deep, Math.abs(2 * s - 1) ** 2.5),
      ),
    );
  }
  const crown = form(WHOLE).centre(0);
  parts.push(tuft([crown[0] + 0.016, crown[1] - 0.004, crown[2]]));
  return merge(parts);
}

/** The colours of boiled carrot: deeper and redder, the core amber instead of pale yellow. */
export const BOILED = tones(BOILED_PAINT);

function boiledFace(f: number, angle: number): Rgb {
  const ray = 0.5 + 0.5 * Math.sin(angle * 7);
  const flesh = mix(BOILED.flesh, BOILED.fleshLight, ray * 0.7);
  return ramp(
    [
      [0, BOILED.heart],
      [0.28, BOILED.core],
      [0.4, BOILED.coreEdge],
      [0.5, flesh],
      [0.9, mix(BOILED.flesh, BOILED.ring, 0.45)],
      [1, BOILED.ring],
    ],
    f,
  );
}

export interface RoundOptions {
  /** "raw": a crisp cut, bright orange. "boiled": a soft rounded edge, deeper orange, an amber core. */
  readonly finish?: "raw" | "boiled";
  /** Turns the rays of the cut face and the wobble of the outline. */
  readonly seed?: number;
  /** How thick the round is (0.42 of its radius if not given, boiled a little more). */
  readonly thick?: number;
  /** Points round it (12). */
  readonly around?: number;
}

/**
 * A round of carrot lying on y 0 round the origin, radius `r`, its cut face up: the skin on its side, the flesh with
 * its rays, a dark ring and the pale core. Rounds of the whole carrot of this family are 0.066 to 0.094 wide in
 * radius; in a dish 0.03 to 0.05 reads well.
 */
export function carrotRound(r: number, o: RoundOptions = {}): BufferGeometry {
  const boiled = o.finish === "boiled";
  const seed = o.seed ?? 0;
  const h = o.thick ?? r * (boiled ? 0.5 : 0.44);
  // [radius, height, where on the cut face: 0 the middle, 1 the skin's edge, above 1 the skin]
  const rows: [number, number, number][] = boiled
    ? [
        [0.9, 0, 2],
        [1, h * 0.35, 1.7],
        [1, h * 0.72, 1.4],
        [0.9, h, 1],
        [0.5, h, 0.5],
        [0.4, h, 0.4],
        [0.28, h + 0.001, 0.28],
        [0, h + 0.001, 0],
      ]
    : [
        [1, 0, 2],
        [1, h - 0.006, 1.5],
        [0.95, h, 1],
        [0.5, h, 0.5],
        [0.4, h, 0.4],
        [0.28, h + 0.001, 0.28],
        [0, h + 0.001, 0],
      ];
  const { geometry } = revolve(
    (u) => {
      const row = rows[Math.round(u)] as [number, number, number];
      return [row[0] * r, row[1]];
    },
    rows.map((_, i) => i),
    o.around ?? 12,
    (_u, a) => 1 + 0.05 * Math.sin(2 * a + seed) + 0.03 * Math.sin(3 * a + seed * 2.3),
  );
  return paint(geometry, (_p, _n, [u, a]) => {
    const f = (rows[Math.round(u)] as [number, number, number])[2];
    if (boiled) return f > 1.2 ? mix(BOILED.body, BOILED.deep, f - 1) : boiledFace(f, a + seed);
    return f > 1.2 ? mix(CARROT.body, CARROT.deep, f - 1) : faceColour(f, a + seed);
  });
}

/** A length of the whole carrot, moved so that its middle is on x 0. */
function length(
  from: number,
  to: number,
  rows: number,
  cut: { start?: boolean; end?: boolean },
  around: number,
  extra: BufferGeometry[] = [],
): BufferGeometry {
  const piece = merge([...body(from, to, rows, cut, around, WHOLE).parts, ...extra]);
  piece.translate(-((from + to) / 2 - 0.5) * LENGTH, 0, 0);
  return piece;
}

/** How thick the whole carrot is at `u` along it: the radius of a round cut there. */
const thickAt = (u: number): number => Math.max(0, curve(RADIUS, u)) * WHOLE;

/**
 * The whole carrot cut up: its leafy end and its root tip at the back, and in front of them four rounds as thick as
 * the root was where they were cut, fallen over one another like dominoes, their cut faces up and towards the player.
 */
export function carrotChopped(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const crown = form(WHOLE).centre(0);
  const top = length(0, 0.2, 6, { end: true }, 12, [
    tuft([crown[0] + 0.014, crown[1] - 0.004, crown[2]], 0.82, false),
  ]);
  // It leans on its greens, so that its cut face looks up a little and catches the light.
  parts.push(place(top, { position: [-0.105, 0.006, -0.105], rotation: [0, -0.95, 0.26] }));
  const tip = length(0.72, 1, 6, { start: true }, 10);
  parts.push(place(tip, { position: [0.125, -0.006, -0.12], rotation: [0, 0.5, 0] }));
  // From the left (the thick end of the root) to the right: each round rests on the one to its right.
  const cuts = [0.3, 0.44, 0.57, 0.68];
  const spacing = 0.1;
  cuts.forEach((u, i) => {
    const r = thickAt(u);
    const lean = i === cuts.length - 1 ? 0.15 : 0.47;
    const x = (i - 1.5) * spacing;
    const z = 0.085 + 0.012 * Math.sin(i * 1.9 + 0.5);
    parts.push(
      place(carrotRound(r, { seed: i * 1.7, thick: 0.04 }), {
        position: [x, r * Math.sin(lean) * 0.98 + r * Math.sin(0.16), z],
        rotation: [0.16, 0, lean],
      }),
    );
  });
  return merge(parts);
}

/**
 * Boiled carrot: seven soft, deep orange rounds in a heap. Five lie in a ring, each resting on the next, and two
 * lean on top of them.
 */
export function carrotCooked(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const ring = 5;
  for (let k = 0; k < ring; k += 1) {
    const a = (k / ring) * Math.PI * 2 + 0.5;
    const r = 0.08 + 0.008 * Math.sin(k * 2.3);
    const out: V3 = [Math.cos(a), 0, Math.sin(a)];
    // The edge towards the next round is the raised one.
    const next: V3 = [-Math.sin(a), 0, Math.cos(a)];
    const lean = 0.36;
    const normal = unit(
      add(add([0, Math.cos(lean), 0], mul(next, -Math.sin(lean))), mul(out, 0.12)),
    );
    parts.push(
      laid(
        carrotRound(r, { finish: "boiled", seed: k * 1.3, around: 12 }),
        [out[0] * 0.118, r * Math.sin(lean) + 0.004, out[2] * 0.118],
        normal,
        k,
      ),
    );
  }
  parts.push(
    laid(
      carrotRound(0.086, { finish: "boiled", seed: 7.1, around: 12 }),
      [-0.03, 0.112, 0.012],
      unit([-0.22, 1, 0.3]),
      0.4,
    ),
  );
  parts.push(
    laid(
      carrotRound(0.074, { finish: "boiled", seed: 9.4, around: 12 }),
      [0.062, 0.128, -0.03],
      unit([0.5, 1, 0.22]),
      1.1,
    ),
  );
  return merge(parts);
}
