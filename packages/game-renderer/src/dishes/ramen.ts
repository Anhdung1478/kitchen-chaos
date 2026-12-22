import type { BufferGeometry } from "three";
import type { RendererKit } from "../kit";
import { PALETTE } from "../style/palette";
import type { Has } from "./build";
import { composer, ingredientGeometry, rad } from "./compose";
import { servedChicken, servedShrimp } from "./parts";
import { BROTH_Y } from "./shared";
import { brothSurface } from "./soup";

/** How far the broth is mixed towards soy brown, so ramen's soup is darker than the clear pho broth. */
const SOY = 0.42;

/** The soy-brown broth. */
export function ramenBroth(kit: RendererKit): BufferGeometry {
  return brothSurface(kit, { deepen: { color: PALETTE.charred, amount: SOY } });
}

/**
 * Ramen: a tall yellow wavy nest at the back, in front of it a boiled egg pair, and chicken or shrimp on each side of
 * the egg, or across the front when there is no egg. Without a topping the nest fills the bowl.
 */
export function ramenFood(kit: RendererKit, has: Has): BufferGeometry {
  const dish = composer();
  const egg = has("boiled-egg");
  const topped = egg || has("chicken") || has("shrimp");
  const nest = ingredientGeometry(kit, "wheat-noodles", "cooked");
  dish.use(
    nest,
    topped
      ? { position: [0, BROTH_Y, -0.04], scale: [0.85, 1.3, 0.85] }
      : { position: [0, BROTH_Y, 0], scale: [1.02, 1.5, 1.02] },
  );
  if (egg) {
    dish.use(ingredientGeometry(kit, "egg", "cooked:boil"), {
      position: [0, BROTH_Y + 0.04, has("chicken") || has("shrimp") ? 0.125 : 0.108],
      rotation: [0, rad(8), 0],
      scale: has("chicken") || has("shrimp") ? 0.66 : 0.76,
    });
  }
  if (has("chicken")) {
    const chicken = servedChicken(kit);
    if (egg) {
      for (const side of [-1, 1]) {
        dish.use(chicken, {
          position: [side * 0.15, BROTH_Y + 0.045, 0],
          rotation: [0, rad(side * 40), 0],
          scale: 0.5,
        });
      }
    } else {
      dish.use(chicken, {
        position: [0, BROTH_Y + 0.05, 0.1],
        rotation: [0, rad(20), 0],
        scale: [1, 0.9, 0.8],
      });
    }
  }
  if (has("shrimp")) {
    const shrimp = servedShrimp(kit);
    const places = egg
      ? ([
          [-0.14, -0.01, 60],
          [0.14, -0.01, -60],
        ] as const)
      : ([
          [-0.11, 0.075, 50],
          [0, 0.13, 0],
          [0.11, 0.075, -50],
        ] as const);
    for (const [x, z, turn] of places) {
      dish.use(shrimp, {
        position: [x, BROTH_Y + 0.055, z],
        rotation: [0.2, rad(turn), 0],
        scale: 0.68,
      });
    }
  }
  return dish.build();
}
