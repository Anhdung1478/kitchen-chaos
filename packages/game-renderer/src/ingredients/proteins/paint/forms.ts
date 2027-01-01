import type { BufferGeometry } from "three";
import { dot, mix, smooth, unit, type Rgb, type V3 } from "../../../paint";

/**
 * Forms and small tools the proteins share. Every piece function of this folder returns painted geometry in the
 * toolkit's conventions: position, normal and colour, lying on y 0 round the origin, its long side along x, not yet
 * lit (`relight` is the last step of a whole model, so the one who places the pieces runs it).
 */

/**
 * Marks the painter's light must leave dark (the bars of the grill, char): their normals are laid over, along `along`
 * and a little upwards, so that neither `relight` nor the kitchen's key light brightens them. Without this a black bar
 * on top of a slice takes the warm light and reads olive.
 */
export function dull(g: BufferGeometry, along: V3 = [1, 0, 0]): BufferGeometry {
  const n = unit([along[0], 0.32, along[2]]);
  const nor = g.getAttribute("normal");
  for (let i = 0; i < nor.count; i += 1) nor.setXYZ(i, n[0], n[1], n[2]);
  nor.needsUpdate = true;
  return g;
}

/** Where a painted shine sits on a form: up, a little to the left and the front. */
const SHINE: V3 = unit([-0.3, 1, 0.38]);

/**
 * A soft painted light in the colours of a form itself (no mark on top of it, which shows as a patch on a coarse
 * form): `c` taken towards `light` where the normal looks at the painter's lamp. `tight` (0 to 1) narrows it.
 */
export function sheen(c: Rgb, n: V3, light: Rgb, strength = 0.6, tight = 0.5): Rgb {
  const d = dot(n, SHINE);
  return mix(c, light, strength * smooth(0.55 + 0.35 * tight, 1, d) ** 1.4);
}

/** The geometry moved up or down so that its lowest point is on y 0. */
export function grounded(g: BufferGeometry): BufferGeometry {
  g.computeBoundingBox();
  g.translate(0, -(g.boundingBox?.min.y ?? 0), 0);
  return g;
}

/** The value at `u` of rows [u, ...values] that rise in u: straight between two rows. */
export function between(rows: readonly (readonly number[])[], u: number): number[] {
  const first = rows[0] as readonly number[];
  const last = rows[rows.length - 1] as readonly number[];
  if (u <= (first[0] as number)) return first.slice(1);
  if (u >= (last[0] as number)) return last.slice(1);
  let i = 1;
  while (((rows[i] as readonly number[])[0] as number) < u) i += 1;
  const a = rows[i - 1] as readonly number[];
  const b = rows[i] as readonly number[];
  const t = (u - (a[0] as number)) / ((b[0] as number) - (a[0] as number));
  return a.slice(1).map((x, k) => x + ((b[k + 1] as number) - x) * t);
}
