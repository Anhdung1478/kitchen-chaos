import { BufferGeometry, Float32BufferAttribute } from "three";
import { deform, type PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import type { ColorValue, Vec3 } from "../../types";
import type { LookBuild } from "../common";
import { placeGroup } from "../helpers";

const C = FOOD.bread;

/** Half the length, half the depth and the height of the loaf: short and fat, 2.2 to 1, as a banh mi is. */
export const LOAF = { half: 0.24, depth: 0.11, height: 0.135 } as const;
/** The height of the widest place, where a banh mi is cut open. */
export const LOAF_CUT = LOAF.height * 0.42;

/** How thick the loaf is at `t` of the way (-1 to 1) from its middle to an end: full for most of it, then pointed. */
const thickness = (t: number): number => (1 - Math.min(1, Math.abs(t)) ** 3) ** 0.8;

/**
 * A point of the crust, `lift` above it: `x` along the loaf, `angle` round it in degrees (0 the front, 90 the top,
 * 270 the bottom).
 */
function onCrust(x: number, angle: number, lift = 0): Vec3 {
  const full = thickness(x / LOAF.half);
  const a = (angle * Math.PI) / 180;
  const up = Math.sin(a);
  const out = Math.cos(a);
  if (up >= 0) {
    const rise = LOAF.height - LOAF_CUT;
    return [x, LOAF_CUT + (rise * full + lift) * up, (LOAF.depth * full + lift) * out];
  }
  // Below the cut the sides stand steeply on a flat bottom.
  const steep = Math.sign(out) * Math.sqrt(Math.abs(out));
  return [x, LOAF_CUT - LOAF_CUT * full * Math.sqrt(-up), LOAF.depth * full * steep];
}

/**
 * A smooth sheet through a grid of points. Its outside is the side from which the rows follow each other to the right
 * and each row runs upwards.
 */
function sheet(rows: readonly (readonly Vec3[])[]): BufferGeometry {
  const points: number[] = [];
  const add = (...corners: readonly (Vec3 | undefined)[]): void => {
    for (const corner of corners) if (corner !== undefined) points.push(...corner);
  };
  for (const [i, row] of rows.slice(1).entries()) {
    const before = rows[i] ?? [];
    for (let k = 1; k < row.length; k += 1) {
      add(before[k - 1], row[k - 1], row[k]);
      add(before[k - 1], row[k], before[k]);
    }
  }
  const flat = new BufferGeometry();
  flat.setAttribute("position", new Float32BufferAttribute(points, 3));
  const smooth = deform(flat, (p) => p);
  flat.dispose();
  return smooth;
}

const spread = (count: number, from: number, to: number): number[] =>
  Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count);

/** Where the crust has a row of points along x: closer together towards the pointed ends. */
const ROWS = spread(14, -90, 90).map((d) => LOAF.half * Math.sin((d * Math.PI) / 180));

/** The crust of the loaf from one angle to another (see onCrust). */
function crust(from: number, to: number, segments: number): BufferGeometry {
  return sheet(ROWS.map((x) => spread(segments, from, to).map((a) => onCrust(x, a))));
}

/** A cut or a bar on the crust: where its middle is, how far it runs along the loaf and round it, and its half width. */
interface Mark {
  readonly x: number;
  readonly angle: number;
  readonly along: number;
  readonly round: number;
  readonly width: number;
}

/** The point of a mark at `s` along it and `side` across it (both -1 to 1), `lift` above the crust. */
function onMark(mark: Mark, s: number, side: number, lift: number): Vec3 {
  const degrees = 180 / Math.PI / LOAF.depth;
  const [dx, dy] = [mark.along, mark.round / degrees];
  const across = (mark.width * side) / Math.hypot(dx, dy);
  return onCrust(
    mark.x + s * dx + across * dy,
    mark.angle - s * mark.round + across * dx * degrees,
    lift,
  );
}

/** A slash that burst open in the oven: pale crumb, wide in the middle and pointed at both ends, a lip of crust behind it. */
function slash(mark: Mark, lip: ColorValue): PartSpec[] {
  const open = (s: number): number => (1 - s * s) ** 0.6;
  const steps = spread(8, -1, 1);
  const crumb = sheet(
    steps.map((s) =>
      spread(4, -1, 1).map((side) =>
        onMark(mark, s, side * open(s), 0.0015 + 0.005 * (1 - side * side) * open(s)),
      ),
    ),
  );
  return [
    { shape: { kind: "geometry", geometry: crumb }, color: C.slash },
    {
      shape: {
        kind: "tube",
        points: steps.map((s) => onMark(mark, s, 1.05 * open(s), 0.002)),
        radius: 0.0065,
        tubularSegments: 8,
        radialSegments: 5,
      },
      color: lip,
    },
  ];
}

function bar(mark: Mark): PartSpec {
  const strip = sheet(
    spread(8, -1, 1).map((s) => [-1, 1].map((side) => onMark(mark, s, side, 0.002))),
  );
  return { shape: { kind: "geometry", geometry: strip }, color: C.grillMark };
}

/** What is on the top of the loaf, raw or grilled: three slashes, pale in every state, and on the grilled one two char bars. */
function crustMarks(cooked: boolean): PartSpec[] {
  const lip = cooked ? C.cookedUnder : C.rawUnder;
  const parts = [-0.115, 0, 0.115].flatMap((x) =>
    slash({ x, angle: 72, along: 0.058, round: 34, width: 0.027 }, lip),
  );
  if (cooked) {
    for (const x of [-0.0575, 0.0575]) {
      parts.push(bar({ x, angle: 72, along: 0.045, round: 62, width: 0.007 }));
    }
  }
  return parts;
}

/** Lying askew, it fills its square tile and picture better than a level bar does, in degrees. */
const YAW = 24;

/** The cut face of a halved loaf at LOAF_CUT, looking up (the lower half's) or down (the lid's). */
function cutFace(up: boolean): BufferGeometry {
  return sheet(ROWS.map((x) => (up ? [0, 180] : [180, 0]).map((a) => onCrust(x, a))));
}

/** One half of a grilled loaf cut open lengthwise, its crumb on the cut: the lower one, or the lid with its slashes. */
export function halfLoaf(half: "lower" | "lid"): PartSpec[] {
  const lid = half === "lid";
  return [
    {
      shape: { kind: "geometry", geometry: lid ? crust(0, 180, 10) : crust(180, 360, 8) },
      // The lower half stands in the shade of the filling: its sides are painted lighter to match the lid.
      color: lid ? C.cooked : C.raw,
    },
    { shape: { kind: "geometry", geometry: cutFace(!lid) }, color: C.crumb },
    ...(lid ? crustMarks(true) : []),
  ];
}

/** A banh mi loaf lying along x: fat, with pointed ends and three pale slashes. */
export function baguette(cooked: boolean): LookBuild {
  const from = cooked ? C.cookedUnder : C.rawUnder;
  const to = cooked ? C.cooked : C.raw;
  return {
    parts: placeGroup(
      [
        {
          shape: { kind: "geometry", geometry: crust(-90, 270, 18) },
          color: to,
          gradient: { axis: "y", from, to },
        },
        ...crustMarks(cooked),
      ],
      [0, (YAW * Math.PI) / 180, 0],
    ),
    material: cooked ? "glossy" : "matte",
    layer: "topping",
    pieces: 1,
  };
}
