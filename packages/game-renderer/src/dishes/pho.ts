import type { BufferGeometry } from "three";
import type { RendererKit } from "../kit";
import { FOOD } from "../style/palette";
import type { Has } from "./build";
import { composer, ingredientGeometry, rad } from "./compose";
import { servedChicken } from "./parts";
import { BROTH_Y } from "./shared";
import { brothSurface } from "./soup";

/** The clear amber broth. */
export function phoBroth(kit: RendererKit): BufferGeometry {
  const { amber: surface, amberEye: eye } = FOOD["soup-bones"];
  return brothSurface(kit, { surface, eye });
}

/**
 * Pho: loops of wide pale rice noodles in the clear broth. With something on top they lie at the back, the meat over the
 * front right and a heap of chopped herbs on the front left, with open broth round them; without, they fill the bowl.
 */
export function phoFood(kit: RendererKit, has: Has): BufferGeometry {
  const dish = composer();
  const chicken = has("chicken");
  const herbs = has("herbs");
  const plain = !chicken && !has("beef");
  const noodles = ingredientGeometry(kit, "rice-noodles", "cooked");
  dish.use(
    noodles,
    plain
      ? { position: [0, BROTH_Y + 0.02, 0], scale: [1.02, 0.9, 0.96] }
      : { position: [0, BROTH_Y + 0.015, -0.055], scale: [0.98, 0.95, 0.82] },
  );
  if (has("beef")) {
    const beef = ingredientGeometry(kit, "beef", "chopped");
    dish.use(beef, {
      position: herbs ? [0.076, BROTH_Y + 0.095, 0.08] : [0.055, BROTH_Y + 0.08, 0.088],
      rotation: [0.15, rad(herbs ? 35 : -25), 0],
      scale: herbs ? [0.82, 0.86, 0.84] : [0.76, 0.78, 0.64],
    });
    if (!herbs) {
      dish.use(beef, {
        position: [-0.06, BROTH_Y + 0.074, 0.082],
        rotation: [0.15, rad(30), 0],
        scale: [0.7, 0.72, 0.6],
      });
    }
  }
  if (chicken) {
    dish.use(servedChicken(kit), {
      position: [herbs ? 0.062 : 0, BROTH_Y + 0.03, herbs ? 0.085 : 0.105],
      rotation: [0, rad(20), 0],
      scale: herbs ? 0.76 : [0.98, 1, 0.76],
    });
  }
  if (herbs) {
    dish.use(ingredientGeometry(kit, "herbs", "chopped"), {
      position: [-0.08, BROTH_Y + 0.05, 0.08],
      rotation: [0, rad(20), 0],
      scale: 0.8,
    });
  }
  return dish.build();
}
