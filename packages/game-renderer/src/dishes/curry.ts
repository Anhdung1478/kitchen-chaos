import type { BufferGeometry } from "three";
import type { RendererKit } from "../kit";
import type { Has } from "./build";
import { composer, ingredientGeometry, rad } from "./compose";
import { servedCarrot, servedChicken, potatoCubes } from "./parts";
import { PLATE_FLOOR } from "./shared";

/** The middle of the sauce and of the rice, left and right of the plate's middle. */
const SAUCE_X = 0.051;
const RICE_X = -0.112;

/**
 * Curry: a white rice dome on the left, a wide curry puddle on the right with the pieces sunk in it. One kind of piece
 * takes the whole puddle; with two, the potato keeps the back and the other lies in front, each a patch of its own.
 */
export function curryFood(kit: RendererKit, has: Has): BufferGeometry {
  const dish = composer();
  dish.use(ingredientGeometry(kit, "curry-block", "cooked"), {
    position: [SAUCE_X, PLATE_FLOOR - 0.002, 0],
    scale: [1.04, 1, 1.08],
  });
  dish.use(ingredientGeometry(kit, "rice", "cooked"), {
    position: [RICE_X, PLATE_FLOOR - 0.002, 0.01],
    scale: [1.02, 1.3, 1.1],
  });
  const chicken = has("chicken");
  const carrot = has("boiled-carrot");
  if (chicken) {
    dish.use(servedChicken(kit), {
      position: has("potato")
        ? [SAUCE_X + 0.02, PLATE_FLOOR + 0.03, 0.1]
        : [SAUCE_X + 0.04, PLATE_FLOOR + 0.025, 0.01],
      rotation: [0, rad(has("potato") ? 12 : 40), 0],
      scale: has("potato") ? [0.9, 0.95, 0.6] : 0.95,
    });
  }
  if (has("potato")) {
    const y = PLATE_FLOOR + 0.06;
    const back = [
      [-0.02, -0.12, 10],
      [0.065, -0.1, 50],
      [0.14, -0.05, 25],
    ] as const;
    const all = [
      [0, -0.1, 10],
      [0.095, -0.075, 50],
      [0.04, 0.01, 30],
      [0.135, 0.035, 15],
      [0.05, 0.115, 55],
    ] as const;
    dish.bake(
      potatoCubes(
        chicken || carrot ? 0.084 : 0.078,
        (chicken || carrot ? back : all).map(([x, z, turn]) => ({
          position: [SAUCE_X + x, y, z],
          rotation: [rad(6), rad(turn), rad(-5)],
        })),
      ),
    );
  }
  if (carrot) {
    dish.use(servedCarrot(kit), {
      position: [SAUCE_X, PLATE_FLOOR + 0.048, 0.1],
      rotation: [0, rad(4), 0],
      scale: [0.92, 0.85, 0.92],
    });
  }
  return dish.build();
}
