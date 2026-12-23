import { Group } from "three";
import type { RendererKit } from "../../kit.js";
import type { ThemeMovers } from "../../scene/theme-movers.js";
import type { LevelLayout } from "../../types.js";
import { fitPlank, type PlankParts } from "./plank.js";

export const TURN = {
  /** The lamp changes this many times each second while it warns: 2 flashes, as the gangplank's. */
  blink: 4,
  /** How far a plank rocks while it warns (radians), and how fast (radians per second). */
  rock: 0.014,
  rockSpeed: 28,
  /** How far a plank rises in the middle of a turn, so that its corners pass over the basket's floor. */
  lift: 0.05,
} as const;

/** One turning plank for each of the layout's, hidden until its first pose. */
export function createSkyBalloonsMovers(kit: RendererKit, layout: LevelLayout): ThemeMovers {
  const root = new Group();
  const planks = (layout.planks ?? []).map(({ pivot, length }): PlankParts => {
    const model = kit.registry.createSync("prop:turning-plank", { theme: "sky-balloons" });
    const plank = fitPlank(kit, model, length);
    model.position.set(pivot.x + 0.5, 0, pivot.y + 0.5);
    model.visible = false;
    root.add(model);
    return plank;
  });

  return {
    root,
    setPlanks(poses) {
      const time = kit.time.value;
      const lit = Math.floor(time * TURN.blink) % 2 === 0;
      const rock = kit.reducedMotion ? 0 : TURN.rock * Math.sin(TURN.rockSpeed * time);
      for (let i = 0; i < planks.length; i += 1) {
        const plank = planks[i];
        if (plank === undefined) continue;
        const pose = poses[i];
        const model = plank.root;
        model.visible = pose !== undefined;
        if (pose === undefined) continue;
        // The model points along +x; a pose's angle grows from +x towards +z.
        model.rotation.y = -pose.angle;
        model.rotation.x = pose.warning ? rock : 0;
        // At a quarter turn (a rest) the board is level with the floor.
        model.position.y = TURN.lift * Math.abs(Math.sin(2 * pose.angle));
        plank.stop.visible = !pose.joined;
        // As on the gangplank: dark while it can be walked, blinking before it turns, steady while it is closed.
        plank.lamp.visible = pose.warning ? lit : !pose.joined;
      }
    },
  };
}
