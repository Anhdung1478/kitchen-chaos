import type { Box3 } from "three";
import { fixtureLayoutOf } from "../../environments/fixtures";
import { buildLevel } from "../../environments/level-builder";
import { preset } from "./preset";
import type { GalleryContext, GalleryView } from "./types";

/** The Sky Balloons with their planks turning a quarter every few seconds. Choose it with `sky-balloons`. */
const VIEW = "sky-balloons";

/** As a stage does it: a rest, then a turn. */
const REST = 3;
const TURN = 0.8;

function build(ctx: GalleryContext): Promise<Box3> {
  const layout = fixtureLayoutOf("sky-balloons");
  const level = buildLevel(ctx.kit, layout);
  ctx.scene.add(level.root);
  // Each plank's first and second direction in the stage, as angles: S to E, W to S, E to N.
  const swings = [
    [Math.PI / 2, 0],
    [Math.PI, Math.PI / 2],
    [0, -Math.PI / 2],
  ] as const;

  const move = (): void => {
    const t = ctx.kit.time.value;
    const k = Math.floor(t / (REST + TURN));
    const into = t - k * (REST + TURN);
    const turned = Math.max(0, into - REST) / TURN;
    level.setPlanks(
      swings.map((angles) => {
        const from = angles[k % 2] ?? 0;
        const to = angles[(k + 1) % 2] ?? 0;
        return {
          angle: from + (to - from) * turned,
          joined: turned === 0,
          warning: turned === 0 && into > REST - 1.5,
        };
      }),
    );
  };
  move();
  ctx.kit.own({ update: move, dispose: () => undefined });

  ctx.scene.updateMatrixWorld(true);
  return Promise.resolve(level.bounds.clone());
}

const params = { theme: "sky-balloons", t: 1 } as const;

export const view: GalleryView = {
  name: VIEW,
  presets: [
    preset(VIEW, "sky-balloons-kitchen", { ...params, quality: "high" }),
    preset(VIEW, "sky-balloons-low", { ...params, quality: "low" }),
  ],
  build,
};
