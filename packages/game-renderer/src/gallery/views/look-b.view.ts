import { Box3, Vector3 } from "three";
import { layoutFromAscii } from "../../environments/ascii-layout";
import { LEVEL_FIXTURES } from "../../environments/fixtures";
import { buildLevel } from "../../environments/level-builder";
import { POT, potX } from "../../environments/night-market/scenery-parts";
import type { LevelTheme } from "../../keys";
import { preset } from "./preset";
import type { GalleryContext, GalleryPreset, GalleryView } from "./types";

/**
 * Milestone 6, look B: a whole level from the game camera with the gangplank laid (`onCounter=1`) or pulled back, at a
 * chosen quality, and with the kit's reduced motion on when the query says `family=env`. `px` frames the Night Market's
 * stall pot close up instead of the level, to look at its steam. Choose it with `look-b`.
 */
const VIEW = "look-b";

function build(ctx: GalleryContext): Promise<Box3> {
  const id: LevelTheme = ctx.params.level ?? "floating-restaurant";
  const fixture = LEVEL_FIXTURES[id];
  const layout = layoutFromAscii(id, fixture.rows, fixture.crates);
  const level = buildLevel(ctx.kit, layout);
  ctx.scene.add(level.root);
  ctx.kit.setReducedMotion(ctx.params.family === "env");
  level.setGangplank(ctx.params.onCounter ? 1 : 0, false);
  ctx.scene.updateMatrixWorld(true);
  if (ctx.params.px !== null && id === "night-market") {
    const at = new Vector3(potX(layout), POT.stand + 0.9, POT.z);
    return Promise.resolve(new Box3(at.clone().addScalar(-0.5), at.clone().addScalar(0.5)));
  }
  return Promise.resolve(level.bounds.clone());
}

const HD = { width: 1280, height: 720 } as const;

const level = (
  name: string,
  id: LevelTheme,
  quality: "low" | "medium" | "high",
  extra: { extended?: boolean; still?: boolean; px?: number } = {},
): GalleryPreset =>
  preset(
    VIEW,
    name,
    {
      level: id,
      theme: id,
      quality,
      t: 1.2,
      onCounter: extra.extended === true,
      ...(extra.still === true ? { family: "env" as const } : {}),
      ...(extra.px === undefined ? {} : { px: extra.px }),
    },
    HD,
  );

export const view: GalleryView = {
  name: VIEW,
  presets: [
    level("lookb-floating-retracted", "floating-restaurant", "high"),
    level("lookb-floating-extended", "floating-restaurant", "high", { extended: true }),
    level("lookb-floating-low", "floating-restaurant", "low"),
    level("lookb-floating-medium", "floating-restaurant", "medium"),
    level("lookb-floating-still", "floating-restaurant", "high", { still: true }),
    level("lookb-market-high", "night-market", "high"),
    level("lookb-market-medium", "night-market", "medium"),
    level("lookb-market-low", "night-market", "low"),
    level("lookb-market-pot", "night-market", "high", { px: 220 }),
    level("lookb-market-pot-still", "night-market", "high", { px: 220, still: true }),
    level("lookb-starter-low", "starter-kitchen", "low"),
    level("lookb-starter-high", "starter-kitchen", "high"),
    level("lookb-test-low", "test-kitchen", "low"),
    level("lookb-test-high", "test-kitchen", "high"),
  ],
  build,
};
