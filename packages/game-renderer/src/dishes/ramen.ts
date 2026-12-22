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
 * Ramen: a tall yellow wavy nest at the back and the toppings in front of it, over the dark broth, because chicken and
 * egg white are lost on the pale noodles. One topping takes the whole front; with two, the egg lies on the left and the
 * chicken or shrimp on the right. Without a topping the nest fills the bowl.
 */
export function ramenFood(kit: RendererKit, has: Has): BufferGeometry {
  const dish = composer();
  const egg = has("boiled-egg");
  const chicken = has("chicken");
  const shrimp = has("shrimp");
  const two = egg && (chicken || shrimp);
  const nest = ingredientGeometry(kit, "wheat-noodles", "cooked");
  if (!egg && !chicken && !shrimp) {
    dish.use(nest, { position: [0, BROTH_Y, 0], scale: [1.02, 1.5, 1.02] });
    return dish.build();
  }
  dish.use(nest, { position: [0, BROTH_Y, -0.08], scale: [0.78, 1.35, 0.66] });
  if (egg) {
    dish.use(ingredientGeometry(kit, "egg", "cooked:boil"), {
      position: two ? [-0.085, BROTH_Y + 0.04, 0.085] : [0, BROTH_Y + 0.04, 0.1],
      rotation: [0, rad(two ? -60 : 8), 0],
      scale: two ? 0.62 : 0.76,
    });
  }
  if (chicken) {
    dish.use(servedChicken(kit), {
      position: two ? [0.105, BROTH_Y + 0.03, 0.06] : [0, BROTH_Y + 0.03, 0.088],
      rotation: [0, rad(20), 0],
      scale: two ? [0.72, 0.9, 0.86] : [1.12, 1, 0.84],
    });
  }
  if (shrimp) {
    const places = two
      ? ([
          [0.075, 0.12, -20],
          [0.14, 0.015, -70],
        ] as const)
      : ([
          [-0.11, 0.075, 50],
          [0, 0.13, 0],
          [0.11, 0.075, -50],
        ] as const);
    for (const [x, z, turn] of places) {
      dish.use(servedShrimp(kit), {
        position: [x, BROTH_Y + 0.055, z],
        rotation: [0.2, rad(turn), 0],
        scale: 0.68,
      });
    }
  }
  return dish.build();
}
