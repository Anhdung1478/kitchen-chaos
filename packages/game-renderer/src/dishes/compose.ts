import { Float32BufferAttribute, type BufferGeometry } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  bakeParts,
  linearRgb,
  normalizeGeometry,
  recolor,
  transformed,
  type PartSpec,
} from "../geometry";
import type { IngredientId, IngredientLook } from "../keys";
import type { RendererKit } from "../kit";
import type { Vec3 } from "../types";

/** The cached geometry of an ingredient look ("ingredient:<id>:<look>"), built through the registry when it is not there yet. */
export function ingredientGeometry(
  kit: RendererKit,
  id: IngredientId,
  look: IngredientLook,
): BufferGeometry {
  const key = `ingredient:${id}:${look}`;
  const cached = kit.geometries.peek(key);
  if (cached !== undefined) return cached;
  kit.registry.createSync(key);
  const built = kit.geometries.peek(key);
  if (built === undefined) throw new Error(`dishes: no cached geometry for ${key}`);
  return built;
}

/** Where and how a piece of cached geometry goes into a dish. Rotation is XYZ radians, scale a number or per axis. */
export type Placement = Pick<PartSpec, "position" | "rotation" | "scale">;

export interface Piece {
  readonly geometry: BufferGeometry;
  readonly place?: Placement;
}

/**
 * One merged geometry of placed pieces. The inputs (cached geometry) are never changed or disposed; the intermediate
 * copies are disposed here. Pass `owned` for geometry built for this dish alone, which is disposed too.
 */
export function assemble(
  pieces: readonly Piece[],
  owned: readonly BufferGeometry[] = [],
): BufferGeometry {
  const placed = pieces.map((piece) => transformed(piece.geometry, piece.place ?? {}));
  const merged = mergeGeometries(placed, false);
  for (const geometry of placed) geometry.dispose();
  for (const geometry of owned) geometry.dispose();
  if (!merged) throw new Error("dishes: the pieces cannot be merged");
  return merged;
}

/** Puts a dish together piece by piece; `build` merges the pieces and disposes what was made for this dish alone. */
export interface Composer {
  /** Places cached geometry, which stays as it is. */
  use(geometry: BufferGeometry, place?: Placement): void;
  /** Bakes parts for this dish and places them as one piece. */
  bake(parts: readonly PartSpec[], place?: Placement): void;
  build(): BufferGeometry;
}

export function composer(): Composer {
  const pieces: Piece[] = [];
  const owned: BufferGeometry[] = [];
  return {
    use: (geometry, place = {}) => {
      pieces.push({ geometry, place });
    },
    bake: (parts, place = {}) => {
      const geometry = bakeParts(parts);
      owned.push(geometry);
      pieces.push({ geometry, place });
    },
    build: () => assemble(pieces, owned),
  };
}

/** A copy without the triangles that have the colour `hex` in all three corners: one part of a baked model taken out. */
export function withoutColor(geometry: BufferGeometry, hex: number): BufferGeometry {
  const source = normalizeGeometry(geometry);
  const [r, g, b] = linearRgb(hex);
  const color = source.getAttribute("color");
  const same = (i: number): boolean =>
    Math.abs(color.getX(i) - r) < 1e-3 &&
    Math.abs(color.getY(i) - g) < 1e-3 &&
    Math.abs(color.getZ(i) - b) < 1e-3;
  const keep: number[] = [];
  for (let i = 0; i + 2 < color.count; i += 3) {
    if (!(same(i) && same(i + 1) && same(i + 2))) keep.push(i, i + 1, i + 2);
  }
  for (const name of ["position", "normal", "uv", "color"] as const) {
    const attribute = source.getAttribute(name);
    const data: number[] = [];
    for (const i of keep) {
      for (let k = 0; k < attribute.itemSize; k += 1) data.push(attribute.getComponent(i, k));
    }
    source.setAttribute(name, new Float32BufferAttribute(data, attribute.itemSize));
  }
  return source;
}

/** Mixes the colour `from` (vertices equal to it, within 1e-3 in linear rgb) `amount` of the way towards `to`. */
export function tint(
  geometry: BufferGeometry,
  from: number,
  to: number,
  amount: number,
): BufferGeometry {
  const [fr, fg, fb] = linearRgb(from);
  const [tr, tg, tb] = linearRgb(to);
  return recolor(geometry, (rgb) =>
    Math.abs(rgb[0] - fr) < 1e-3 && Math.abs(rgb[1] - fg) < 1e-3 && Math.abs(rgb[2] - fb) < 1e-3
      ? [fr + (tr - fr) * amount, fg + (tg - fg) * amount, fb + (tb - fb) * amount]
      : rgb,
  );
}

/** Mixes every vertex whose position `inside` accepts `amount` of the way towards the colour `to`. */
export function tintWhere(
  geometry: BufferGeometry,
  inside: (p: Vec3) => boolean,
  to: number,
  amount: number,
): BufferGeometry {
  const [tr, tg, tb] = linearRgb(to);
  return recolor(geometry, (rgb, p) =>
    inside(p)
      ? [
          rgb[0] + (tr - rgb[0]) * amount,
          rgb[1] + (tg - rgb[1]) * amount,
          rgb[2] + (tb - rgb[2]) * amount,
        ]
      : rgb,
  );
}

export type Axis = "x" | "y" | "z";

/**
 * Half of a model made of separate pieces: the triangles on one side of a cutting plane across `axis`. The plane is
 * the one near the middle (between the 35th and 65th percentile of the triangle centres) that cuts the fewest
 * triangles, so it falls in a gap between pieces where there is one. `side` "low" keeps the small coordinates.
 */
export function clipHalf(
  geometry: BufferGeometry,
  axis: Axis,
  side: "low" | "high",
): BufferGeometry {
  const source = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  const position = source.getAttribute("position");
  const slot = axis === "x" ? 0 : axis === "y" ? 1 : 2;
  const value = (vertex: number): number =>
    slot === 0 ? position.getX(vertex) : slot === 1 ? position.getY(vertex) : position.getZ(vertex);
  const triangles = position.count / 3;
  const centre: number[] = [];
  const low: number[] = [];
  const high: number[] = [];
  for (let t = 0; t < triangles; t += 1) {
    const a = value(t * 3);
    const b = value(t * 3 + 1);
    const c = value(t * 3 + 2);
    centre.push((a + b + c) / 3);
    low.push(Math.min(a, b, c));
    high.push(Math.max(a, b, c));
  }
  const sorted = [...centre].sort((p, q) => p - q);
  const from = Math.floor(sorted.length * 0.35);
  const to = Math.ceil(sorted.length * 0.65);
  let bestCut = sorted[Math.floor(sorted.length / 2)] ?? 0;
  let bestCount = Infinity;
  for (let i = from; i < to; i += 1) {
    const cut = sorted[i] ?? 0;
    let count = 0;
    for (let t = 0; t < triangles; t += 1) {
      if ((low[t] ?? 0) < cut && (high[t] ?? 0) > cut) count += 1;
    }
    if (count < bestCount) {
      bestCount = count;
      bestCut = cut;
    }
  }
  const attributes = ["position", "normal", "uv", "color"] as const;
  const arrays = attributes.map((name) => ({
    name,
    size: source.getAttribute(name).itemSize,
    data: [] as number[],
  }));
  for (let t = 0; t < triangles; t += 1) {
    const keep = side === "low" ? (centre[t] ?? 0) <= bestCut : (centre[t] ?? 0) > bestCut;
    if (!keep) continue;
    for (const { name, size, data } of arrays) {
      const attribute = source.getAttribute(name);
      for (let v = t * 3; v < t * 3 + 3; v += 1) {
        for (let k = 0; k < size; k += 1) data.push(attribute.getComponent(v, k));
      }
    }
  }
  source.dispose();
  const out = geometry.clone();
  for (const name of Object.keys(out.attributes)) out.deleteAttribute(name);
  out.setIndex(null);
  out.clearGroups();
  for (const { name, size, data } of arrays)
    out.setAttribute(name, new Float32BufferAttribute(data, size));
  return out;
}

/** Radians from degrees, for readable placements. */
export const rad = (degrees: number): number => (degrees * Math.PI) / 180;
