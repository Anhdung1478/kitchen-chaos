import type { BufferGeometry } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { bakeParts, linearRgb, recolor, transformed, type PartSpec } from "../geometry";
import type { IngredientId, IngredientLook } from "../keys";
import type { RendererKit } from "../kit";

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

/** Radians from degrees, for readable placements. */
export const rad = (degrees: number): number => (degrees * Math.PI) / 180;
