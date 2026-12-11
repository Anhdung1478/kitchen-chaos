import type { BufferGeometry } from "three";
import type { RendererKit } from "../kit";
import { FOOD } from "../style/palette";
import { assemble, ingredientGeometry, tint, tintWhere } from "./compose";
import { BROTH_SCALE, BROTH_Y } from "./shared";

/** The fat ring round the edge of the puddle model (radius 0.185) takes the broth colour: on a bowl it read as a pie crust. */
const RING_FROM = 0.15;

export interface BrothOptions {
  /** Colour the broth is mixed towards, and how far (0 to 1). Without it the broth keeps its amber. */
  readonly deepen?: { readonly color: number; readonly amount: number };
}

/**
 * The broth surface of a bowl: the cached broth puddle (the geometry of the cooked soup-bones look) at the soup height,
 * with its edge ring in the broth colour and the fat dots kept. One geometry per dish, built once.
 */
export function brothSurface(kit: RendererKit, options: BrothOptions = {}): BufferGeometry {
  const source = ingredientGeometry(kit, "soup-bones", "cooked");
  const plain = tintWhere(
    source,
    ([x, , z]) => Math.hypot(x, z) > RING_FROM,
    FOOD["soup-bones"].broth,
    1,
  );
  const owned: BufferGeometry[] = [plain];
  let surface = plain;
  if (options.deepen) {
    surface = tint(plain, FOOD["soup-bones"].broth, options.deepen.color, options.deepen.amount);
    owned.push(surface);
  }
  return assemble(
    [
      {
        geometry: surface,
        place: { position: [0, BROTH_Y, 0], scale: [BROTH_SCALE, 1, BROTH_SCALE] },
      },
    ],
    owned,
  );
}
