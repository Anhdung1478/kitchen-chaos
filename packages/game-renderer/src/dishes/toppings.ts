import type { BufferGeometry } from "three";
import { bakeParts } from "../geometry";
import { chickenPiece, drumstick } from "../ingredients/proteins/paint";
import { shrimpModel } from "../ingredients/proteins/shrimp";
import { merge, place, type V3 } from "../paint";

/** Pieces of food that more than one family of dishes has. */

/** A steamed shrimp as a topping: small, lying down in a curl, without feelers and eyes. Fewer rings make it lighter. */
export function toppingShrimp(rings = 12): BufferGeometry {
  const { build, shade } = shrimpModel(true, { rings, face: false });
  const baked = bakeParts(build().parts);
  const shaded = shade(baked);
  baked.dispose();
  return shaded;
}

/** One piece of a serving of chicken: how large, where it lies, how it is turned. */
export interface ChickenCut {
  readonly size: number;
  readonly at: V3;
  readonly rotation: V3;
}

/** Boiled chicken: the end of a leg with its white bone, and pieces of meat beside it. */
export function servedChicken(leg: ChickenCut, pieces: readonly ChickenCut[]): BufferGeometry {
  /** No two pieces of meat are cut alike. */
  const seeds = [1, 2.3, 3.7];
  return merge([
    place(drumstick({ finish: "boiled", size: leg.size, seed: 3, coarse: true }), {
      position: leg.at,
      rotation: leg.rotation,
    }),
    ...pieces.map(({ size, at, rotation }, k) =>
      place(chickenPiece({ seed: seeds[k] ?? k, size }), { position: at, rotation }),
    ),
  ]);
}
