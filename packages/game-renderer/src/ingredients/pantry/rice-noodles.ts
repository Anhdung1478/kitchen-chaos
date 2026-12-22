import { FOOD } from "../../style/palette";
import type { Vec3 } from "../../types";
import type { LookBuild } from "../common";
import { centred, placeGroup } from "../helpers";
import { noodleRibbon, type RibbonLook } from "./noodle-ribbon";

const C = FOOD["rice-noodles"];

/** An oval of `steps` points round (x, z), its axis turned by `turn`, rising and falling `wave` twice on the way round. */
function loop(
  {
    x,
    z,
    y,
    long,
    wide,
    turn,
    wave,
  }: { x: number; z: number; y: number; long: number; wide: number; turn: number; wave: number },
  steps: number,
): Vec3[] {
  return Array.from({ length: steps }, (_, i): Vec3 => {
    const a = (i / steps) * Math.PI * 2;
    const [u, v] = [long * Math.cos(a), wide * Math.sin(a)];
    return [
      x + u * Math.cos(turn) - v * Math.sin(turn),
      y + wave * Math.sin(2 * a + turn),
      z + u * Math.sin(turn) + v * Math.cos(turn),
    ];
  });
}

const DRY: RibbonLook = { width: 0.036, thickness: 0.036, color: C.raw, edge: C.rawEdge };

/** One turn of the skein: a wide loop at either end, gathered to half its width in the middle. */
function skeinTurn(long: number, wide: number, y: number): Vec3[] {
  return Array.from({ length: 24 }, (_, i): Vec3 => {
    const a = (i / 24) * Math.PI * 2;
    const x = long * Math.cos(a);
    return [x, y + 0.012 * Math.cos(2 * a), wide * Math.sin(a) * (0.62 + 1.15 * Math.cos(a) ** 2)];
  });
}

/** Dry rice noodles: flat ribbons folded into a skein, a loop at either end, held in the middle by a blue paper band. */
export function noodleSkein(): LookBuild {
  const parts = (
    [
      [0.215, 0.145, 0.04],
      [0.18, 0.112, 0.068],
      [0.145, 0.079, 0.092],
      [0.11, 0.045, 0.11],
    ] as const
  ).flatMap(([long, wide, y]) => noodleRibbon(skeinTurn(long, wide, y), DRY, true));
  parts.push({
    shape: { kind: "roundedBox", size: [0.05, 0.115, 0.215], radius: 0.02 },
    color: C.band,
    position: [0, 0.0575, 0],
  });
  return {
    parts: centred(placeGroup(parts, [0, 0.42, 0])),
    material: "matte",
    layer: "topping",
    pieces: 1,
  };
}

const SOFT: RibbonLook = { width: 0.036, thickness: 0.026, color: C.cooked, edge: C.cookedEdge };
/** The loops of the cooked nest, from the bottom up. */
const LOOPS = [
  { x: 0, z: 0, y: 0.035, long: 0.19, wide: 0.168, turn: 0.2, wave: 0.01 },
  { x: 0.004, z: -0.004, y: 0.042, long: 0.148, wide: 0.127, turn: 0.35, wave: 0.01 },
  { x: -0.052, z: 0.022, y: 0.06, long: 0.145, wide: 0.12, turn: 0.9, wave: 0.012 },
  { x: 0.07, z: -0.03, y: 0.082, long: 0.127, wide: 0.104, turn: 2.2, wave: 0.012 },
  { x: 0.066, z: -0.024, y: 0.09, long: 0.087, wide: 0.064, turn: 2.2, wave: 0.01 },
  { x: 0.012, z: 0.07, y: 0.104, long: 0.12, wide: 0.087, turn: 0.1, wave: 0.012 },
  { x: -0.035, z: -0.057, y: 0.12, long: 0.11, wide: 0.08, turn: -0.4, wave: 0.012 },
] as const;

/** Cooked rice noodles: soft wide ribbons in loose loops across each other. Nothing green on it: green means herbs. */
export function riceNoodleNest(): LookBuild {
  return {
    parts: centred(LOOPS.flatMap((at) => noodleRibbon(loop(at, 26), SOFT, true))),
    material: "glossy",
    layer: "base",
    pieces: 1,
  };
}
