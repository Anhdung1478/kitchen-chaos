import type { Box3 } from "three";
import { createChef } from "../../animation/chef-rig";
import { layoutFromAscii } from "../../environments/ascii-layout";
import { LEVEL_FIXTURES } from "../../environments/fixtures";
import { buildLevel, tileToWorld } from "../../environments/level-builder";
import { createFxSystem } from "../../fx/fx-system";
import { CHEF_IDS, type IngredientId, type ModelKey, type SlotIndex } from "../../keys";
import { preset } from "./preset";
import type { GalleryContext, GalleryView } from "./types";

/**
 * The Volcano Rim in an eruption that starts again and again, with a chef on each spawn: the rumble (the glow on the
 * cone, the stones that hop), growing shadows, falling embers and floor fires with their flames. Choose it with
 * `volcano-rim`. The crater kitchen (6-5) by default; `keys=env:volcano-rim` shows the lava river (6-4) and any
 * `keys=hazard:...` a small kitchen with the hazards side by side at fixed moments.
 */
const VIEW = "volcano-rim";

interface Tile {
  readonly x: number;
  readonly y: number;
}
interface Stage {
  readonly rows: readonly string[];
  readonly crates: Readonly<Record<string, IngredientId>>;
  /** Tiles the embers fall on, one after another. */
  readonly targets: readonly Tile[];
  readonly burning: readonly Tile[];
  /** Shadows that stand still at one moment, instead of the eruption's timetable. */
  readonly still?: readonly (Tile & { readonly grown: number })[];
}

const CRATER: Stage = {
  ...LEVEL_FIXTURES["volcano-rim"],
  targets: [
    { x: 3, y: 2 },
    { x: 12, y: 2 },
    { x: 8, y: 8 },
    { x: 3, y: 6 },
    { x: 13, y: 5 },
  ],
  burning: [
    { x: 6, y: 2 },
    { x: 10, y: 6 },
  ],
};

/** The lava river (6-4), copied from the content package like the fixtures. */
const RIVER: Stage = {
  rows: [
    "#################",
    "#CrkeuC~~CUUUFCC#",
    "#p.....~~......G#",
    "#l.1.........2.G#",
    "#v.............C#",
    "#y...B.~~.C....X#",
    "#h...B.~~.C....O#",
    "#t..3.......4..C#",
    "#C.............C#",
    "#CCCCTC~~CPCCKDC#",
    "#################",
  ],
  crates: {
    r: "rice",
    k: "pork",
    e: "egg",
    u: "cucumber",
    p: "rice-paper",
    l: "lettuce",
    v: "rice-noodles",
    y: "curry-block",
    h: "chicken",
    t: "potato",
  },
  targets: [
    { x: 4, y: 4 },
    { x: 11, y: 4 },
    { x: 8, y: 8 },
  ],
  burning: [{ x: 6, y: 2 }],
};

/** Shadows at five moments, a fire on the floor and one on a stove, lava and a chef, close together. */
const CLOSE: Stage = {
  rows: ["###########", "#CkUBOXuCC#", "#.........#", "#...1..~~.#", "#......~~.#", "###########"],
  crates: { k: "pork", u: "cucumber" },
  targets: [],
  burning: [
    { x: 5, y: 3 },
    { x: 9, y: 2 },
  ],
  still: [
    { x: 1, y: 2, grown: 0.05 },
    { x: 3, y: 2, grown: 0.35 },
    { x: 2, y: 3, grown: 0.65 },
    { x: 6, y: 2, grown: 0.9 },
    { x: 1, y: 4, grown: 1 },
  ],
};

/** One round of the timetable, in seconds: the rumble, then a shadow every `stagger`, each growing for `fall`. */
const ROUND = { length: 9, rumble: 3, stagger: 0.4, fall: 1.5 } as const;

const ON_STATION: Readonly<Record<string, ModelKey>> = {
  U: "cookware:pot",
  F: "cookware:pan",
  O: "container:plate",
};

function build(ctx: GalleryContext): Promise<Box3> {
  const { kit } = ctx;
  const keys = ctx.params.keys ?? [];
  const stage = keys.some((k) => k.startsWith("hazard:"))
    ? CLOSE
    : keys.includes("env:volcano-rim")
      ? RIVER
      : CRATER;
  const layout = layoutFromAscii("volcano-rim", stage.rows, stage.crates);
  const level = buildLevel(kit, layout);
  ctx.scene.add(level.root);

  for (const s of layout.stations) {
    const key = ON_STATION[stage.rows[s.y]?.charAt(s.x) ?? ""];
    if (key === undefined) continue;
    const item = kit.registry.createSync(key, { theme: "volcano-rim" });
    level.itemAnchor(s.id, item.position);
    item.rotation.y = level.station(s.id).rotation.y;
    level.root.add(item);
  }
  stage.rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x += 1) {
      const spawn = Number(row.charAt(x));
      if (!(spawn >= 1 && spawn <= 4)) continue;
      const slot = (spawn - 1) as SlotIndex;
      const rig = createChef(kit, CHEF_IDS[slot] ?? "tomato", { slot });
      tileToWorld(x, y, rig.root.position);
      level.root.add(rig.root);
    }
  });

  const fx = createFxSystem(kit);
  ctx.scene.add(fx.root);
  const flamesAt = ({ x, y }: Tile) => fx.loop("flames", { x: x + 0.5, y: 0.1, z: y + 0.5 });
  stage.burning.forEach(flamesAt);
  const landing = stage.targets.map(flamesAt);

  const move = (): void => {
    const t = kit.time.value % ROUND.length;
    const grown = stage.targets.map((_, i) => (t - ROUND.rumble - i * ROUND.stagger) / ROUND.fall);
    grown.forEach((g, i) => landing[i]?.setIntensity(g >= 1 ? 1 : 0));
    level.setEruption({
      // It swells within half a second and dies down in the last one.
      rumble: Math.max(0, Math.min(1, t / 0.5, ROUND.rumble + 0.5 - t)),
      shadows:
        stage.still ??
        stage.targets
          .map((tile, i) => ({ ...tile, grown: grown[i] ?? 0 }))
          .filter((s) => s.grown > 0 && s.grown < 1),
      fires: [...stage.burning, ...stage.targets.filter((_, i) => (grown[i] ?? 0) >= 1)],
    });
  };
  move();
  kit.own({ update: move, dispose: () => undefined });

  ctx.scene.updateMatrixWorld(true);
  return Promise.resolve(level.bounds.clone());
}

const p = { theme: "volcano-rim", quality: "high" } as const;
const hazards: ModelKey[] = ["hazard:ember", "hazard:shadow", "hazard:floor-fire"];

export const view: GalleryView = {
  name: VIEW,
  presets: [
    // The moments: the rumble, shadows and embers, all tiles burning.
    preset(VIEW, "volcano-rim-rumble", { ...p, t: 1.55 }),
    preset(VIEW, "volcano-rim-kitchen", { ...p, t: 4.35 }),
    preset(VIEW, "volcano-rim-burning", { ...p, t: 7.5 }),
    preset(VIEW, "volcano-rim-low", { ...p, quality: "low", t: 4.35 }),
    preset(VIEW, "volcano-rim-river", { ...p, keys: ["env:volcano-rim"], t: 4.35 }),
    // Close up, near the pixels a tile has in the game on a small screen, and a wide look at the surroundings.
    preset(VIEW, "volcano-rim-hazards", { ...p, keys: hazards, px: 130, t: 2 }),
    preset(VIEW, "volcano-rim-hazards-low", { ...p, quality: "low", keys: hazards, px: 130, t: 2 }),
    preset(
      VIEW,
      "volcano-rim-game-scale",
      { ...p, keys: hazards, px: 48, t: 2 },
      { width: 640, height: 360 },
    ),
    preset(VIEW, "volcano-rim-cone", { ...p, t: 1.55, px: 32 }),
  ],
  build,
};
