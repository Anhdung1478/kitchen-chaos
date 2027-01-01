import type { BufferGeometry } from "three";
import { CARROT } from "../ingredients/produce/paint";
import {
  add,
  clamp01,
  hash,
  lerp,
  merge,
  mix,
  mul,
  paint,
  smooth,
  sub,
  surface,
  tube,
  unit,
} from "../paint";
import type { V3 } from "../paint";

/** Where a heap of pickled carrot lies in an open loaf that is long in x and open towards z. */
export interface CarrotHeap {
  /** The front edge of the bed the heap starts on; the ground is at y 0. */
  readonly edge: V3;
  /** How wide the heap is at the edge, and how much wider where it ends. */
  readonly wide: number;
  readonly fan?: number;
  /** How many shreds it is made of. */
  readonly count: number;
}

/** Half the thickness of a shred. */
const THICK = 0.0062;
/** Every shred is a three-sided sliver bent in the middle of its length. */
const ROWS = [0, 0.1, 0.5, 0.9, 1] as const;

/** From the bed inside the loaf over its crust down to the ground before it: [height over the edge, distance from it]. */
const FALL: readonly (readonly [number, number])[] = [
  [0.05, -0.085],
  [0.042, -0.02],
  [0.012, 0.03],
  [-0.06, 0.05],
  [-0.105, 0.082],
];

/**
 * Long thin shreds of pickled carrot in a loose heap that spills out of the loaf: the lower ones deep orange, those on
 * top light, most of them running down and some across, so that it reads as a tangle.
 */
export function carrotHeap({ edge, wide, fan = 0.03, count }: CarrotHeap): {
  heap: BufferGeometry;
  shadow: BufferGeometry;
} {
  const last = FALL.length - 1;
  /** The point of the heap's underside at x and at `t` of the way down. */
  const under = (x: number, t: number): V3 => {
    const at = clamp01(t) * last;
    const i = Math.min(last - 1, Math.floor(at));
    const [a, b] = [FALL[i] ?? [0, 0], FALL[i + 1] ?? [0, 0]];
    const y = edge[1] + lerp(a[0], b[0], at - i);
    return [edge[0] + x, Math.max(THICK, y), edge[2] + lerp(a[1], b[1], at - i)];
  };
  const outwards = (x: number, t: number): V3 => {
    const d = sub(under(x, t + 0.12), under(x, t - 0.12));
    return unit([0, d[2], -d[1]]);
  };
  const hump = (x: number): number => 0.018 * (1 - Math.min(1, (2 * x) / wide) ** 2);
  /** The shreds deep in the heap are not seen one by one: a deep orange body stands for them. */
  const sheet = (
    share: number,
    high: number,
    rows: readonly number[],
    flip: boolean,
  ): BufferGeometry =>
    surface(
      (v, t) => {
        const x = v * (wide + fan * t) * (share + 0.06 * Math.sin(t * 23));
        return add(under(x, t), mul(outwards(x, t), hump(x) + high));
      },
      [-1, 0, 1],
      rows,
      { flip },
    );
  const body = sheet(0.37, 0.003, [0.2, 0.36, 0.5, 0.68, 0.86], true);
  const shreds: BufferGeometry[] = [paint(body, () => mix(CARROT.deep, CARROT.body, 0.1))];
  for (let k = 0; k < count; k += 1) {
    const high = k / (count - 1);
    const across = (k * 0.618 + 0.3) % 1;
    // Now and then one has slipped down in front.
    const slipped = k % 9 === 4;
    const middle = slipped ? 0.92 : lerp(0.16, 0.78, hash(k, 2, 5));
    const turn = (hash(k, 3, 5) - 0.5) * (slipped || k % 4 === 0 ? 2.8 : 1.3);
    const half = lerp(0.045, 0.06, hash(k, 4, 5));
    const x0 = (across - 0.5) * (wide + fan * middle);
    const bow = 0.05 * (hash(k, 5, 5) - 0.5);
    const centre = (s: number): V3 => {
      const along = (s - 0.5) * 2 * half;
      const bend = bow * (1 - (2 * s - 1) ** 2);
      const x = x0 + along * Math.sin(turn) + bend * Math.cos(turn);
      const t = middle + (along * Math.cos(turn) - bend * Math.sin(turn)) / 0.24;
      return add(under(x, t), mul(outwards(x, t), hump(x) + 0.004 + 0.024 * high));
    };
    const { geometry } = tube(centre, (u) => (u <= 0 || u >= 1 ? 0 : THICK), ROWS, 3);
    const tone = mix(
      mix(CARROT.body, CARROT.light, smooth(0, 0.45, high)),
      mix(CARROT.light, CARROT.streak, 0.3 + 0.6 * hash(k, 6, 5)),
      smooth(0.35, 1, high),
    );
    shreds.push(
      paint(geometry, (_p, n) => mix(mix(tone, CARROT.deep, 0.35), tone, smooth(-0.3, 0.7, n[1]))),
    );
  }
  /** Seen only from below, as wide as the heap: it casts the shadow of the shreds. */
  const shadow = paint(sheet(0.47, 0.014, [0.05, 0.3, 0.5, 0.7, 0.9], false), () => CARROT.deep);
  return { heap: merge(shreds), shadow };
}
