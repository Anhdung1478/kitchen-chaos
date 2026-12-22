import type { BufferGeometry } from "three";
import type { RendererKit } from "../kit";
import type { Has } from "./build";
import { composer, ingredientGeometry, rad } from "./compose";
import { plainRice, servedCarrot, servedChicken, servedPotato } from "./parts";
import { PLATE_FLOOR } from "./shared";

/** Curry: a white rice dome on the left half, a curry puddle on the right with the pieces sunk in it. */
export function curryFood(kit: RendererKit, has: Has): BufferGeometry {
  const dish = composer();
  const sunk = PLATE_FLOOR + 0.025;
  dish.use(ingredientGeometry(kit, "curry-block", "cooked"), {
    position: [0.07, PLATE_FLOOR - 0.002, 0],
    scale: [0.92, 1, 0.88],
  });
  dish.use(plainRice(kit), {
    position: [-0.1, PLATE_FLOOR - 0.002, 0.01],
    scale: [1.1, 1.3, 1.1],
  });
  const chicken = has("chicken");
  const potato = has("potato");
  if (chicken) {
    dish.use(servedChicken(kit), {
      position: potato ? [0.085, sunk, 0.085] : [0.08, sunk, 0.02],
      rotation: [0, rad(40), 0],
      scale: potato ? 0.68 : 0.95,
    });
  }
  if (potato) {
    dish.use(servedPotato(kit), {
      position: chicken || has("boiled-carrot") ? [0.12, sunk, -0.055] : [0.1, sunk, 0],
      rotation: [0, rad(10), 0],
      scale: chicken || has("boiled-carrot") ? 0.6 : 0.85,
    });
  }
  if (has("boiled-carrot")) {
    dish.use(servedCarrot(kit), {
      position: [0.03, PLATE_FLOOR + 0.046, 0.1],
      rotation: [0, rad(-6), 0],
      scale: 0.78,
    });
  }
  return dish.build();
}
