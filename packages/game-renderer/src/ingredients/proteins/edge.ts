import type { BufferGeometry } from "three";
import { linearRgb, recolor } from "../../geometry";
import type { ColorValue } from "../../types";

/**
 * A `shade` step for `shadedModel`: every vertex of colour `body` that does not face up or down (the sides and the
 * bevel of an extruded slab) takes the colour `edge`, so a flat cut gets a pale or crisp rim. Top and bottom faces keep
 * `body`. Needs the normals of the baked geometry, so it must run on the geometry as baked.
 */
export function edgeShade(
  body: ColorValue,
  edge: ColorValue,
): (baked: BufferGeometry) => BufferGeometry {
  const [br, bg, bb] = linearRgb(body);
  const edgeRgb = linearRgb(edge);
  return (baked) => {
    const normals = baked.getAttribute("normal");
    return recolor(baked, (rgb, _p, i) => {
      const same =
        Math.abs(rgb[0] - br) < 1e-3 &&
        Math.abs(rgb[1] - bg) < 1e-3 &&
        Math.abs(rgb[2] - bb) < 1e-3;
      return same && Math.abs(normals.getY(i)) < 0.85 ? edgeRgb : rgb;
    });
  };
}

/** A closed ellipse outline with `count` points (semi-axes `a` along x and `b` along y). */
export function ellipse(a: number, b: number, count = 16): [number, number][] {
  return Array.from({ length: count }, (_, i) => {
    const t = (i / count) * Math.PI * 2;
    return [a * Math.cos(t), b * Math.sin(t)];
  });
}
