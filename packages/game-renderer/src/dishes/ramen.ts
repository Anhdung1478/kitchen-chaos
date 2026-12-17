import type { BufferGeometry } from "three";
import type { RendererKit } from "../kit";
import { PALETTE } from "../style/palette";
import { assemble, ingredientGeometry, rad, type Piece } from "./compose";
import { BROTH_Y } from "./shared";
import { brothSurface } from "./soup";

/** How far the broth is mixed towards soy brown, so ramen's soup is darker than the clear pho broth. */
const SOY = 0.42;

/** The soy-brown broth. */
export function ramenBroth(kit: RendererKit): BufferGeometry {
  return brothSurface(kit, { deepen: { color: PALETTE.charred, amount: SOY } });
}

/** Ramen: a tall yellow wavy nest at the back, a boiled egg pair in front, a chicken pile on each side. */
export function ramenFood(kit: RendererKit): BufferGeometry {
  const chicken = ingredientGeometry(kit, "chicken", "cooked");
  return assemble([
    {
      geometry: ingredientGeometry(kit, "wheat-noodles", "cooked"),
      place: { position: [0, BROTH_Y, -0.04], scale: [0.85, 1.3, 0.85] },
    },
    {
      geometry: ingredientGeometry(kit, "egg", "cooked:boil"),
      place: { position: [0, BROTH_Y + 0.04, 0.125], rotation: [0, rad(8), 0], scale: 0.66 },
    },
    ...[-1, 1].map((side): Piece => ({
      geometry: chicken,
      place: {
        position: [side * 0.15, BROTH_Y + 0.045, 0.0],
        rotation: [0, rad(side * 40), 0],
        scale: 0.5,
      },
    })),
  ]);
}
