import type { Box3 } from "three";
import { createChef } from "../../animation/chef-rig";
import { layoutFromAscii } from "../../environments/ascii-layout";
import { LEVEL_FIXTURES } from "../../environments/fixtures";
import { buildLevel, tileToWorld } from "../../environments/level-builder";
import { CHEF_IDS, type LevelTheme, type ModelKey, type SlotIndex } from "../../keys";
import { preset } from "./preset";
import type { GalleryContext, GalleryPreset, GalleryView } from "./types";

/**
 * A whole level built by the level builder from its ASCII fixture, framed like the game, with a chef on each spawn and
 * a pot, pan or steamer on the matching stoves (U, F, M) and a plate on the serving window to show scale. Choose it with `level`.
 */
const VIEW = "level";

const ON_STATION: Readonly<Record<string, ModelKey>> = {
  U: "cookware:pot",
  F: "cookware:pan",
  M: "cookware:steamer",
};

async function build(ctx: GalleryContext): Promise<Box3> {
  const id: LevelTheme = ctx.params.level ?? "starter-kitchen";
  const fixture = LEVEL_FIXTURES[id];
  const layout = layoutFromAscii(id, fixture.rows, fixture.crates);
  const level = buildLevel(ctx.kit, layout);
  ctx.scene.add(level.root);
  level.setGangplank(1, false);

  // The plate stack already shows its plates; the extra plate goes on the first serving window, as if about to be served.
  const pass = layout.stations.find((s) => s.type === "serving-window");
  for (const s of layout.stations) {
    const key = s === pass ? "container:plate" : ON_STATION[fixture.rows[s.y]?.charAt(s.x) ?? ""];
    if (key === undefined) continue;
    const item = await ctx.kit.registry.create(key, { theme: id });
    level.itemAnchor(s.id, item.position);
    item.rotation.y = level.station(s.id).rotation.y;
    level.root.add(item);
  }

  for (const [y, row] of fixture.rows.entries()) {
    for (let x = 0; x < row.length; x += 1) {
      const spawn = Number(row.charAt(x));
      if (!(spawn >= 1 && spawn <= 4)) continue;
      const slot = (spawn - 1) as SlotIndex;
      const rig = createChef(ctx.kit, CHEF_IDS[slot] ?? "tomato", { slot });
      tileToWorld(x, y, rig.root.position);
      level.root.add(rig.root);
    }
  }

  ctx.scene.updateMatrixWorld(true);
  return level.bounds.clone();
}

const p = (name: string, level: LevelTheme, quality: "high" | "low" = "high"): GalleryPreset =>
  preset(VIEW, name, { level, theme: level, quality, t: 1 });

export const view: GalleryView = {
  name: VIEW,
  presets: [
    p("level-starter-kitchen", "starter-kitchen"),
    p("level-night-market", "night-market"),
    p("level-floating-restaurant", "floating-restaurant"),
    p("level-test-kitchen", "test-kitchen"),
    p("level-night-market-low", "night-market", "low"),
    p("level-floating-restaurant-low", "floating-restaurant", "low"),
  ],
  build,
};
