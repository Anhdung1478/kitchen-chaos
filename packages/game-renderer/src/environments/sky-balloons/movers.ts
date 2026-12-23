import { Group, type Object3D } from "three";
import type { RendererKit } from "../../kit.js";
import type { ThemeMovers } from "../../scene/theme-movers.js";
import type { LevelLayout } from "../../types.js";

/** Lamp flashes each second. */
const BLINK = 4;

interface Plank {
  readonly root: Object3D;
  readonly stop: Object3D | undefined;
  readonly lamp: Object3D | undefined;
}

/** One turning plank for each of the layout's, hidden until its first pose. */
export function createSkyBalloonsMovers(kit: RendererKit, layout: LevelLayout): ThemeMovers {
  const root = new Group();
  const planks = (layout.planks ?? []).map(({ pivot, length }): Plank => {
    const plank = kit.registry.createSync("prop:turning-plank", { theme: "sky-balloons" });
    plank.position.set(pivot.x + 0.5, 0, pivot.y + 0.5);
    plank.visible = false;
    root.add(plank);
    // From the pivot tile's far edge to the far edge of the last tile.
    const deck = plank.getObjectByName("deck");
    if (deck) {
      deck.position.x = -0.5;
      deck.scale.x = length;
    }
    const stop = plank.getObjectByName("stop");
    if (stop) stop.position.x = length - 0.5;
    return { root: plank, stop, lamp: plank.getObjectByName("lamp") };
  });

  return {
    root,
    setPlanks(poses) {
      const lit = Math.floor(kit.time.value * BLINK) % 2 === 0;
      for (let i = 0; i < planks.length; i += 1) {
        const plank = planks[i] as Plank;
        const pose = poses[i];
        plank.root.visible = pose !== undefined;
        if (pose === undefined) continue;
        // The model points along +x; a pose's angle grows from +x towards +z.
        plank.root.rotation.y = -pose.angle;
        if (plank.stop) plank.stop.visible = !pose.joined;
        if (plank.lamp) plank.lamp.visible = !pose.warning || lit;
      }
    },
  };
}
