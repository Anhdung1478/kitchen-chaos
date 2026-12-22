import type { BufferGeometry } from "three";
import type { RendererKit } from "../kit";
import { FOOD } from "../style/palette";
import { assemble, ingredientGeometry, tint } from "./compose";
import { BROTH_SCALE, BROTH_Y } from "./shared";

/** The surface of a soup, and what is inside its drops of fat. */
export interface BrothPaint {
  readonly surface: number;
  readonly eye: number;
}

/**
 * The broth surface of a bowl: the cached broth (the geometry of the cooked soup-bones look) at the soup height with its
 * eyes of fat, in the amber of the broth or in `paint`. One geometry per family, built once.
 */
export function brothSurface(kit: RendererKit, paint?: BrothPaint): BufferGeometry {
  const { broth, eye } = FOOD["soup-bones"];
  const source = ingredientGeometry(kit, "soup-bones", "cooked");
  const owned: BufferGeometry[] = [];
  let surface = source;
  if (paint) {
    const painted = tint(source, broth, paint.surface, 1);
    surface = tint(painted, eye, paint.eye, 1);
    owned.push(painted, surface);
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
