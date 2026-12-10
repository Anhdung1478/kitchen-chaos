import { Color, Mesh, SRGBColorSpace, type BufferGeometry, type Material } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { buildShape, linearRgb, recolor } from "../geometry.js";
import type { ModelFamily } from "../keys.js";
import { setModelMeta, type ModelAnchors } from "../meta.js";
import type { ModelContext } from "../registry.js";
import type { ColorValue } from "../types.js";

/** sRGB lightness moved `amount` of the way to white. */
export function lighten(hex: ColorValue, amount: number): ColorValue {
  const hsl = { h: 0, s: 0, l: 0 };
  const c = new Color(hex);
  c.getHSL(hsl, SRGBColorSpace);
  return c.setHSL(hsl.h, hsl.s, hsl.l + (1 - hsl.l) * amount, SRGBColorSpace).getHex();
}

/** One point of a lathe profile with the colour its vertices get. */
export interface PaintedPoint {
  readonly r: number;
  readonly y: number;
  readonly color: ColorValue;
}

/**
 * A lathe whose vertices take the colour of the profile point they were revolved from. Two points a hair apart
 * with different colours make a hard colour edge (a band) without a gradient across a wide triangle.
 */
export function paintedLathe(points: readonly PaintedPoint[], segments: number): BufferGeometry {
  const white = buildShape({
    kind: "lathe",
    points: points.map((p) => [p.r, p.y] as const),
    segments,
  });
  const colors = points.map((p) => linearRgb(p.color));
  const painted = recolor(white, (rgb, [x, y, z]) => {
    const r = Math.hypot(x, z);
    let best = 0;
    let bestDistance = Infinity;
    points.forEach((p, i) => {
      const distance = (p.r - r) ** 2 + (p.y - y) ** 2;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = i;
      }
    });
    return colors[best] ?? rgb;
  });
  white.dispose();
  return painted;
}

/** Merges baked geometries into one and disposes the inputs. */
export function combine(parts: readonly BufferGeometry[]): BufferGeometry {
  const merged = mergeGeometries([...parts], false);
  for (const part of parts) part.dispose();
  if (!merged) throw new Error("combine: the geometries cannot be merged");
  return merged;
}

export interface VesselMeta {
  readonly family: ModelFamily;
  readonly anchors: ModelAnchors;
  readonly footprint: readonly [number, number];
}

/** A shadow-casting mesh of a cached geometry with its model metadata. */
export function modelMesh(
  ctx: ModelContext,
  geometry: BufferGeometry,
  material: Material,
  meta: VesselMeta,
): Mesh {
  const mesh = new Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  setModelMeta(mesh, { key: ctx.key, blockout: false, ...meta });
  return mesh;
}
