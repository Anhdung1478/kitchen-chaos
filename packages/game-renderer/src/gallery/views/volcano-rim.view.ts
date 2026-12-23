import type { Box3 } from "three";
import { fixtureLayoutOf } from "../../environments/fixtures";
import { buildLevel } from "../../environments/level-builder";
import { createFxSystem } from "../../fx/fx-system";
import { preset } from "./preset";
import type { GalleryContext, GalleryView } from "./types";

/**
 * The Volcano Rim in an eruption that starts again and again: the rumble, growing shadows, falling embers and floor
 * fires with their flames. Choose it with `volcano-rim`.
 */
const VIEW = "volcano-rim";

/** One round, in seconds. */
const ROUND = 8;
const TILES = [
  { x: 3, y: 2 },
  { x: 12, y: 2 },
  { x: 8, y: 8 },
  { x: 4, y: 7 },
  { x: 13, y: 6 },
] as const;
const BURNING = [
  { x: 5, y: 2 },
  { x: 9, y: 2 },
] as const;

function build(ctx: GalleryContext): Promise<Box3> {
  const level = buildLevel(ctx.kit, fixtureLayoutOf("volcano-rim"));
  ctx.scene.add(level.root);
  const fx = createFxSystem(ctx.kit);
  ctx.scene.add(fx.root);
  for (const { x, y } of BURNING) fx.loop("flames", { x: x + 0.5, y: 0.1, z: y + 0.5 });

  const move = (): void => {
    const t = ctx.kit.time.value % ROUND;
    level.setEruption({
      rumble: Math.max(0, 1 - t / 3),
      // Each shadow starts 0.4 s after the one before and grows for 1.5 s.
      shadows: TILES.map((tile, i) => ({ ...tile, grown: (t - i * 0.4) / 1.5 })).filter(
        (s) => s.grown > 0 && s.grown < 1,
      ),
      fires: BURNING,
    });
  };
  move();
  ctx.kit.own({ update: move, dispose: () => undefined });

  ctx.scene.updateMatrixWorld(true);
  return Promise.resolve(level.bounds.clone());
}

const params = { theme: "volcano-rim", t: 1.3 } as const;

export const view: GalleryView = {
  name: VIEW,
  presets: [
    preset(VIEW, "volcano-rim-kitchen", { ...params, quality: "high" }),
    preset(VIEW, "volcano-rim-low", { ...params, quality: "low" }),
  ],
  build,
};
