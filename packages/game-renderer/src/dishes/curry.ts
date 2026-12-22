import type { BufferGeometry } from "three";
import { creamSwirl, curryPool } from "../ingredients/pantry/curry-block";
import type { RendererKit } from "../kit";
import type { Has } from "./build";
import { composer, rad } from "./compose";
import { servedCarrot, servedChicken, potatoCubes } from "./parts";
import { riceDome } from "./rice";
import { PLATE_FLOOR } from "./shared";

/** The middle of the sauce and of the rice, left and right of the plate's middle. */
const SAUCE_X = 0.034;
const RICE = { x: -0.135, z: -0.045, radius: 0.12, height: 0.14 } as const;

/**
 * Curry: a dark pool of sauce over most of the plate with the pieces sunk in it, a small white rice dome at its back left. One kind of piece
 * takes the whole puddle; with two, the potato keeps the back and the other lies in front, each a patch of its own.
 */
export function curryFood(kit: RendererKit, has: Has): BufferGeometry {
  const dish = composer();
  const chicken = has("chicken");
  const carrot = has("boiled-carrot");
  const plain = !chicken && !carrot && !has("potato");
  dish.bake(plain ? [curryPool(), creamSwirl(0.1, 0.05, 1.4)] : [curryPool()], {
    position: [SAUCE_X, PLATE_FLOOR - 0.002, 0],
    rotation: [0, rad(100), 0],
    scale: [1.17, 1, 1.13],
  });
  dish.bake(riceDome(kit, RICE, { count: 70 }), {
    position: [RICE.x, PLATE_FLOOR - 0.002, RICE.z],
  });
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
        chicken || carrot ? 0.088 : 0.078,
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
