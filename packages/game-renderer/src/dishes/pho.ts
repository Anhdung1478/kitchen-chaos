import type { BufferGeometry } from "three";
import { noodleNest } from "../ingredients/pantry/noodle-nest";
import type { RendererKit } from "../kit";
import { FOOD } from "../style/palette";
import type { Has } from "./build";
import { composer, ingredientGeometry, rad } from "./compose";
import { servedChicken } from "./parts";
import { BROTH_Y } from "./shared";
import { brothSurface } from "./soup";

/** The clear amber broth. */
export function phoBroth(kit: RendererKit): BufferGeometry {
  return brothSurface(kit);
}

/** The noodles of a plain bowl, where nothing hides them: a large swirl with a smaller one in its middle. */
const SWIRL = {
  color: FOOD["rice-noodles"].cooked,
  radius: 0.19,
  tube: 0.019,
  waves: 3,
  seed: 45,
  strands: 5,
  inner: 0.72,
  rise: 1.1,
} as const;

/**
 * Pho: two pale rice-noodle nests stacked in the bowl (the hole of the big one is filled by the small one), partly
 * under the broth; the meat over the front right, a heap of chopped herbs on the front left. A bowl with noodles only
 * gets a tidy swirl instead.
 */
export function phoFood(kit: RendererKit, has: Has): BufferGeometry {
  const dish = composer();
  const chicken = has("chicken");
  const herbs = has("herbs");
  if (!chicken && !has("beef")) {
    dish.bake(noodleNest(SWIRL), { position: [0, BROTH_Y, 0] });
    dish.bake(noodleNest(SWIRL), {
      position: [0, BROTH_Y + 0.03, 0],
      rotation: [0, rad(130), 0],
      scale: [0.56, 0.8, 0.56],
    });
  } else {
    const noodles = ingredientGeometry(kit, "rice-noodles", "cooked");
    // Chicken is nearly as pale as the noodles, so it needs open broth between the two; two toppings need the room.
    const back = chicken || herbs;
    const z = back ? -0.07 : -0.03;
    const size = back ? 0.86 : 1;
    dish.use(noodles, { position: [0, BROTH_Y - 0.015, z], scale: 1.26 * size });
    dish.use(noodles, {
      position: [0, BROTH_Y + 0.045 * size, z],
      rotation: [0, rad(40), 0],
      scale: 0.91 * size,
    });
  }
  if (has("beef")) {
    const beef = ingredientGeometry(kit, "beef", "chopped");
    dish.use(beef, {
      position: herbs ? [0.08, BROTH_Y + 0.055, 0.075] : [0.057, BROTH_Y + 0.075, 0.1],
      rotation: [0.15, rad(herbs ? 35 : -25), 0],
      scale: herbs ? [0.86, 0.86, 1.1] : 0.78,
    });
    if (!herbs) {
      dish.use(beef, {
        position: [-0.066, BROTH_Y + 0.07, 0.092],
        rotation: [0.15, rad(30), 0],
        scale: 0.72,
      });
    }
  }
  if (chicken) {
    dish.use(servedChicken(kit), {
      position: [herbs ? 0.075 : 0, BROTH_Y + 0.03, herbs ? 0.085 : 0.105],
      rotation: [0, rad(20), 0],
      scale: herbs ? 0.76 : [1.06, 1, 0.76],
    });
  }
  if (herbs) {
    dish.use(ingredientGeometry(kit, "herbs", "chopped"), {
      position: [-0.08, BROTH_Y + 0.05, 0.08],
      rotation: [0, rad(20), 0],
      scale: 0.92,
    });
  }
  return dish.build();
}
