import { Group, type Object3D } from "three";
import type { RendererKit } from "../../kit.js";
import { createInstancePool, type ThemeMovers } from "../../scene/theme-movers.js";
import type { LevelLayout } from "../../types.js";

const THEME = "volcano-rim";
/** The most of each that are drawn at once: a snapshot carries no more embers or fires. */
export const CAPACITY = 40;
/** The ember falls while its shadow grows from 1 - `share` to 1, from `height`. */
const FALL = { share: 0.4, height: 6 } as const;

/** The shadows, the falling embers, the burning tiles and the glow on the cone. */
export function createVolcanoRimMovers(
  kit: RendererKit,
  _layout: LevelLayout,
  env: Object3D,
): ThemeMovers {
  const root = new Group();
  const shadows = createInstancePool(kit, root, "hazard:shadow", THEME, CAPACITY);
  const embers = createInstancePool(kit, root, "hazard:ember", THEME, CAPACITY);
  const fires = createInstancePool(kit, root, "hazard:floor-fire", THEME, CAPACITY);
  const glow = env.getObjectByName("cone-glow");

  return {
    root,
    setEruption({ rumble, shadows: marked, fires: burning }) {
      let falling = 0;
      for (let i = 0; i < marked.length; i += 1) {
        const mark = marked[i];
        if (mark === undefined) continue;
        const x = mark.x + 0.5;
        const z = mark.y + 0.5;
        shadows.set(i, x, 0.012, z, 0.25 + 0.75 * mark.grown);
        const left = (1 - mark.grown) / FALL.share;
        if (left > 1) continue;
        embers.set(falling, x, 0.2 + FALL.height * left, z, 1);
        falling += 1;
      }
      shadows.show(marked.length);
      embers.show(falling);
      for (let i = 0; i < burning.length; i += 1) {
        const fire = burning[i];
        if (fire !== undefined) fires.set(i, fire.x + 0.5, 0, fire.y + 0.5, 1);
      }
      fires.show(burning.length);
      glow?.scale.setScalar(1 + rumble);
    },
  };
}
