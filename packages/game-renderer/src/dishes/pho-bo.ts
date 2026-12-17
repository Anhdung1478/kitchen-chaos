import type { BufferGeometry } from "three";
import type { RendererKit } from "../kit";
import { assemble, ingredientGeometry, rad } from "./compose";
import { BROTH_Y } from "./shared";
import { brothSurface } from "./soup";

/** The clear amber broth. */
export function phoBroth(kit: RendererKit): BufferGeometry {
  return brothSurface(kit);
}

/**
 * Pho bo: two pale rice-noodle nests stacked in the middle (the hole of the big one is filled by the small one), partly
 * under the broth; red beef slices laid over the front right, a heap of chopped herbs on the front left.
 */
export function phoBoFood(kit: RendererKit): BufferGeometry {
  const noodles = ingredientGeometry(kit, "rice-noodles", "cooked");
  return assemble([
    { geometry: noodles, place: { position: [0, BROTH_Y - 0.015, -0.03], scale: 1.26 } },
    {
      geometry: noodles,
      place: { position: [0, BROTH_Y + 0.045, -0.03], rotation: [0, rad(40), 0], scale: 0.91 },
    },
    {
      geometry: ingredientGeometry(kit, "beef", "chopped"),
      place: {
        position: [0.055, BROTH_Y + 0.075, 0.1],
        rotation: [0.15, rad(-25), 0],
        scale: 0.78,
      },
    },
    {
      geometry: ingredientGeometry(kit, "herbs", "chopped"),
      place: { position: [-0.085, BROTH_Y + 0.045, 0.075], rotation: [0, rad(20), 0], scale: 0.8 },
    },
  ]);
}
