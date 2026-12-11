import type { BufferGeometry } from "three";
import type { RendererKit } from "../kit";
import { assemble, ingredientGeometry, rad } from "./compose";
import { PLATE_FLOOR } from "./shared";

/** The sauce puddle: the model a plate's liquid anchor would place, narrower than a full plate, on the right half. */
const SAUCE = { x: 0.07, scale: [0.92, 1, 0.88] } as const;

/** Curry rice: a white rice dome on the left half, a curry puddle on the right with potato, carrot and chicken sunk in it. */
export function curryRiceFood(kit: RendererKit): BufferGeometry {
  const sunk = PLATE_FLOOR + 0.025;
  return assemble([
    {
      geometry: ingredientGeometry(kit, "curry-block", "cooked"),
      place: { position: [SAUCE.x, PLATE_FLOOR - 0.002, 0], scale: SAUCE.scale },
    },
    {
      geometry: ingredientGeometry(kit, "rice", "cooked"),
      place: { position: [-0.1, PLATE_FLOOR - 0.002, 0.01], scale: [1.1, 1.3, 1.1] },
    },
    {
      geometry: ingredientGeometry(kit, "potato", "cooked"),
      place: { position: [0.11, sunk, -0.055], rotation: [0, rad(10), 0], scale: 0.5 },
    },
    {
      geometry: ingredientGeometry(kit, "carrot", "cooked"),
      place: {
        position: [0.14, PLATE_FLOOR + 0.045, 0.085],
        rotation: [0, rad(-30), 0],
        scale: 0.6,
      },
    },
    {
      geometry: ingredientGeometry(kit, "chicken", "cooked"),
      place: { position: [0.04, sunk, 0.075], rotation: [0, rad(40), 0], scale: 0.5 },
    },
  ]);
}
