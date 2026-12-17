import type { Box3 } from "three";
import { layoutFromAscii } from "../../environments/ascii-layout";
import { LEVEL_FIXTURES } from "../../environments/fixtures";
import { buildLevel } from "../../environments/level-builder";
import { preset } from "./preset";
import type { GalleryContext, GalleryView } from "./types";

/**
 * The Floating Restaurant with its gangplank pulled in: the gap must read as water. Framed like the game, or (at a few
 * pixels per tile) wide enough to show the horizon fade, the far hills and the low sun. Choose it with `floating-water`.
 */
const VIEW = "floating-water";

function build(ctx: GalleryContext): Promise<Box3> {
  const fixture = LEVEL_FIXTURES["floating-restaurant"];
  const layout = layoutFromAscii("floating-restaurant", fixture.rows, fixture.crates);
  const level = buildLevel(ctx.kit, layout);
  ctx.scene.add(level.root);
  level.setGangplank(0, false);
  ctx.scene.updateMatrixWorld(true);
  return Promise.resolve(level.bounds.clone());
}

const params = { theme: "floating-restaurant", quality: "high", t: 1 } as const;

export const view: GalleryView = {
  name: VIEW,
  presets: [
    preset(VIEW, "floating-gangplank-retracted", params),
    preset(VIEW, "floating-horizon", { ...params, px: 16 }),
  ],
  build,
};
