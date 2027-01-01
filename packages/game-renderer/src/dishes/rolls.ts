import type { BufferGeometry } from "three";
import { NOODLE, noodleStrand, RICE_PAPER, ricePaperRoll } from "../ingredients/pantry/paint";
import { cucumberSlice, LETTUCE, lettuceLeaf } from "../ingredients/produce/paint";
import { porkSlice } from "../ingredients/proteins/paint";
import {
  merge,
  mix,
  paint,
  place,
  recoloured,
  ribbon,
  smooth,
  span,
  surface,
  trianglesOf,
  type V3,
} from "../paint";
import type { Has } from "./build";
import { into, part, PLATE, serve, shade, type Part, type Slot } from "./serve";
import { PLATE_FLOOR } from "./shared";
import type { DishComponentName } from "./table";
import { toppingShrimp } from "./toppings";

const ROLL = { length: 0.43, radius: 0.071 } as const;
/** The axis of a roll lies this high, and its skin is this far from the axis on top. */
const AXIS = ROLL.radius * 0.8;

/** The three rolls side by side, from the back to the front, fanned a little. */
const SLOTS: readonly Slot[] = [
  { at: [-0.01, PLATE_FLOOR, -0.142], yaw: 0.16 },
  { at: [0, PLATE_FLOOR, 0.004], yaw: 0.1 },
  { at: [0.012, PLATE_FLOOR, 0.148], yaw: 0.04 },
];
/** Inside a roll, along its top: two places for what shows through the skin, and its two ends, where greens stick out. */
const IN_ROLL = { left: -0.092, right: 0.092, ends: ROLL.length / 2 } as const;

/** Presses a flat piece lying on y 0 against the inside of the skin: its depth goes round the roll. In place. */
function pressed(g: BufferGeometry, x: number, turn: number): BufferGeometry {
  const pos = g.getAttribute("position");
  const nor = g.getAttribute("normal");
  for (let i = 0; i < pos.count; i += 1) {
    const a = turn + pos.getZ(i) / ROLL.radius;
    const r = ROLL.radius + pos.getY(i);
    const [c, s] = [Math.cos(a), Math.sin(a)];
    pos.setXYZ(i, pos.getX(i) + x, AXIS + r * c, r * s);
    const [nx, ny, nz] = [nor.getX(i), nor.getY(i), nor.getZ(i)];
    nor.setXYZ(i, nx, ny * c - nz * s, ny * s + nz * c);
  }
  return g;
}

/** Lets the frosted skin veil a piece that lies under it. In place. */
const veiled = (g: BufferGeometry, amount: number): BufferGeometry =>
  recoloured(g, (c) => mix(c, RICE_PAPER.rim, amount));

/** The angle round a roll at a height and a depth: 0 is its top, a quarter turn its front. */
const roundRoll = (y: number, z: number): number => Math.atan2(z, y - AXIS);

/** What of a painted roll is skin and what is a filling seen through it: its triangles, sorted by where they lie. */
function seenThrough(skin: BufferGeometry, lettuce: boolean, noodles: boolean): Part[] {
  const pos = skin.getAttribute("position");
  const lists = new Map<DishComponentName, number[]>();
  for (let i = 0; i + 2 < pos.count; i += 3) {
    const mean = (of: (k: number) => number): number => (of(i) + of(i + 1) + of(i + 2)) / 3;
    const a = roundRoll(
      mean((k) => pos.getY(k)),
      mean((k) => pos.getZ(k)),
    );
    // The skin is double and white at the two ends, and underneath nobody sees it.
    const clear = Math.abs(mean((k) => pos.getX(k))) < 0.37 * ROLL.length && Math.abs(a) < 2;
    const shown = !clear ? "paper" : a < 0.1 ? lettuce && "lettuce" : noodles && "rice-noodles";
    const component = shown === false ? "paper" : shown;
    const list = lists.get(component);
    if (list === undefined) lists.set(component, [i]);
    else list.push(i);
  }
  const parts = [...lists].map(([component, first]) =>
    part(component, "glazed", trianglesOf(skin, first)),
  );
  skin.dispose();
  return parts;
}

/** A plain underside of a roll, which casts its shadow. */
const underRoll = (): BufferGeometry =>
  paint(
    surface(
      (u, a) => {
        // As flat as the roll is where it lies.
        const c = Math.cos(a);
        const r = ROLL.radius * (Math.abs(u) > 0.45 ? 0.6 : 1) * (c < 0 ? 1 + 0.25 * c : 1);
        return [u * ROLL.length, AXIS + r * c * (c < 0 ? 0.8 : 1), -r * Math.sin(a)];
      },
      [-0.49, -0.42, 0.42, 0.49],
      span(4, 0.55 * Math.PI, 1.45 * Math.PI),
    ),
    () => RICE_PAPER.rim,
  );

/** A roll: what fills it along its length shows through the skin, green at the back and white noodles at the front. */
function roll(slot: Slot, seed: number, has: Has): Part[] {
  const noodles = has("rice-noodles");
  const skin = ricePaperRoll({
    ...ROLL,
    seed,
    through: (_s, p) => {
      const a = roundRoll(p[1], p[2]);
      if (has("lettuce") && a < 0.1) return mix(LETTUCE.fresh, LETTUCE.green, smooth(0.1, -0.5, a));
      return noodles ? NOODLE.rice.cooked.light : undefined;
    },
  });
  const lines: BufferGeometry[] = [];
  // The noodles along the front draw soft lines through the skin.
  for (const [k, turn] of (noodles ? [0.72, 0.98, 1.24] : []).entries()) {
    const line = span(9).map((s) => {
      const a = turn + 0.07 * Math.sin(s * 7 + k * 2 + seed);
      const n: V3 = [0, Math.cos(a), Math.sin(a)];
      const r = ROLL.radius + 0.002;
      return { p: [(s - 0.5) * (ROLL.length - 0.11), AXIS + r * n[1], r * n[2]] as V3, n };
    });
    lines.push(
      ribbon(
        line,
        (s) => 0.011 * Math.sin(Math.PI * s) ** 0.4,
        () => mix(NOODLE.rice.cooked.shade, RICE_PAPER.sheet, 0.5),
      ),
    );
  }
  const parts = [
    ...seenThrough(skin, has("lettuce"), noodles),
    shade("paper", "glazed", underRoll()),
  ];
  if (noodles) parts.push(part("rice-noodles", "glazed", ...lines));
  return parts.map((p) => ({ ...p, geometry: into(slot, p.geometry) }));
}

/** Two shrimps in a roll, pressed flat against the skin, veiled by it: belly to belly, or back to back. `one` is not changed. */
function shrimp(slot: Slot, one: BufferGeometry, backs: boolean): Part {
  const list = [IN_ROLL.left, IN_ROLL.right].map((x, k) => {
    const g = place(one.clone(), {
      rotation: [0, (k === 0) !== backs ? -0.95 : 3.1, 0],
      scale: [0.52, 0.32, 0.5],
    });
    g.computeBoundingBox();
    g.translate(0, -(g.boundingBox?.max.y ?? 0) * 0.2, 0);
    return pressed(veiled(g, 0.06), x, 0);
  });
  return part("shrimp", "glazed", into(slot, merge(list)));
}

/** A long slice of grilled belly in a roll, pressed against the skin and veiled by it. */
function pork(slot: Slot, seed: number): Part {
  const slice = place(porkSlice({ seed: seed * 1.9 + 2, bars: [0.27, 0.73], size: 0.9 }), {
    scale: [1, 0.25, 0.76],
  });
  return part("pork", "glazed", into(slot, pressed(veiled(slice, 0.1), 0, 0)));
}

/** Slices of cucumber in a row along a roll, pressed against the skin. */
function cucumber(slot: Slot, seed: number): Part {
  const slices = [-0.115, 0, 0.115].map((x, k) =>
    pressed(cucumberSlice(0.056, { seed: seed + k * 1.3, thick: 0.009, around: 10 }), x, 0.12),
  );
  return part("cucumber", "dry", into(slot, merge(slices)));
}

/** Frilled lettuce standing out of both ends of a roll. */
function lettuce(slot: Slot, seed: number): Part {
  const leaves = [-1, 1].map((end) =>
    place(lettuceLeaf(0.12, { seed: seed + end, pale: 0.35, arch: 0.2 }), {
      position: [end * (IN_ROLL.ends - 0.01), AXIS * 0.5, -0.01],
      rotation: [0.25, end > 0 ? 0 : Math.PI, 0.1],
    }),
  );
  return shade("lettuce", "dry", into(slot, merge(leaves)));
}

/** Rice noodles hanging out of the ends of a roll, in front of the greens. */
function noodles(slot: Slot): Part {
  const strands: BufferGeometry[] = [];
  for (const end of [-1, 1]) {
    for (const k of [0, 1]) {
      const path = (s: number): V3 => [
        end * (IN_ROLL.ends - 0.05 + (0.085 - 0.02 * k) * s),
        AXIS * (1.1 - 0.75 * s * s),
        0.018 + 0.024 * k + 0.014 * Math.sin(s * 3 + k),
      ];
      strands.push(
        noodleStrand(path, [0, 0.03, 0.35, 0.7, 0.97, 1], {
          kind: "rice",
          wide: 0.011,
          thick: 0.007,
        }),
      );
    }
  }
  return part("rice-noodles", "glazed", into(slot, merge(strands)));
}

/**
 * Three fresh rolls side by side, what is in them showing through the clear paper: shrimp, pork or cucumber along the
 * top, lettuce along the back and out of both ends, noodles along the front.
 */
export function rollsFood(has: Has): BufferGeometry {
  // All shrimps are one shrimp, built once and laid down six times.
  const one = has("shrimp") ? toppingShrimp() : undefined;
  const parts = SLOTS.flatMap((slot, k) => [
    ...roll(slot, k + 1, has),
    ...(one ? [shrimp(slot, one, k === 1)] : []),
    ...(has("pork") ? [pork(slot, k)] : []),
    ...(has("cucumber") ? [cucumber(slot, k)] : []),
    ...(has("lettuce") ? [lettuce(slot, k * 3 + 2)] : []),
    ...(has("rice-noodles") ? [noodles(slot)] : []),
  ]);
  one?.dispose();
  return serve(
    parts,
    { floor: PLATE_FLOOR, reach: 0.04, shade: 0.8 },
    { glazed: { shade: 0.6 } },
    PLATE,
  );
}
