import { Group, type Object3D } from "three";
import type { RendererKit } from "../../kit.js";
import type { ThemeMovers } from "../../scene/theme-movers.js";
import type { LevelLayout } from "../../types.js";
import { createCrowd, type Crowd } from "../busy-street/crowd.js";
import { fitPlank, lampSide, PLANK, type PlankParts } from "./plank.js";

export const TURN = {
  /** The lamp changes this many times each second while it warns: 2 flashes, as the gangplank's. */
  blink: 4,
  /** How far a plank rocks while it warns (radians), and how fast (radians per second). */
  rock: 0.06,
  rockSpeed: 28,
  /** How far a plank rises in the middle of a turn, so that its corners pass over the basket's floor. */
  lift: 0.05,
} as const;

/** A plank of the level, and where its lamp stands: it stays there while the plank turns. */
interface LevelPlank extends PlankParts {
  /** The bars of its length: a stand-in that is posed for each closed plank in turn, and the copies it leaves. */
  readonly bars: { readonly stand: Object3D; readonly crowd: Crowd };
  readonly lampAt: { readonly x: number; readonly z: number; readonly turn: number };
}

/**
 * One turning plank for each of the layout's, hidden until its first pose. The lamps are alike, so all their posts are
 * one draw call and all that are lit another, however many planks a level has; so are the bars that close the planks of
 * one length.
 */
export function createSkyBalloonsMovers(kit: RendererKit, layout: LevelLayout): ThemeMovers {
  const root = new Group();
  const barsOf = new Map<number, LevelPlank["bars"]>();
  const planks = (layout.planks ?? []).map((plankLayout): LevelPlank => {
    const { pivot, length } = plankLayout;
    const model = kit.registry.createSync("prop:turning-plank", { theme: "sky-balloons" });
    const plank = fitPlank(kit, model, length);
    model.position.set(pivot.x + 0.5, 0, pivot.y + 0.5);
    model.visible = false;
    model.remove(plank.post, plank.lamp, plank.stop);
    let bars = barsOf.get(length);
    if (bars === undefined) {
      const stand = new Group();
      stand.name = `bars:${length}`;
      stand.rotation.order = model.rotation.order;
      stand.add(plank.stop);
      const capacity = (layout.planks ?? []).filter((other) => other.length === length).length;
      bars = { stand, crowd: createCrowd(kit, root, stand, [plank.stop], capacity) };
      barsOf.set(length, bars);
    }
    root.add(model);
    const [dx, dz] = lampSide(layout, plankLayout);
    const lampAt = {
      x: model.position.x + dx * PLANK.lamp.out,
      z: model.position.z + dz * PLANK.lamp.out,
      // The arm leads along -x to the hub.
      turn: Math.atan2(-dz, dx),
    };
    return { ...plank, bars, lampAt };
  });
  const [first] = planks;
  if (first === undefined) return { root };

  // The first plank's lamp stands in for all of them.
  const signal = new Group();
  signal.name = "signal";
  signal.position.y = PLANK.lamp.y;
  signal.add(first.post, first.lamp);
  for (const part of signal.children) {
    part.position.set(0, 0, 0);
    part.rotation.set(0, 0, 0);
  }
  const posts = createCrowd(kit, root, signal, [first.post], planks.length);
  const lamps = createCrowd(kit, root, signal, [first.lamp], planks.length);

  return {
    root,
    setPlanks(poses) {
      const time = kit.time.value;
      const lit = Math.floor(time * TURN.blink) % 2 === 0;
      const rock = kit.reducedMotion ? 0 : TURN.rock * Math.sin(TURN.rockSpeed * time);
      posts.clear();
      lamps.clear();
      for (let i = 0; i < planks.length; i += 1) planks[i]?.bars.crowd.clear();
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
        if (!pose.joined) {
          const { stand, crowd } = plank.bars;
          stand.position.copy(model.position);
          stand.rotation.copy(model.rotation);
          crowd.add();
        }
        // As on the gangplank: dark while it can be walked, blinking before it turns, steady while it is closed.
        const { x, z, turn } = plank.lampAt;
        signal.position.x = x;
        signal.position.z = z;
        signal.rotation.y = turn;
        posts.add();
        if (pose.warning ? lit : !pose.joined) lamps.add();
      }
      posts.show();
      lamps.show();
      for (let i = 0; i < planks.length; i += 1) planks[i]?.bars.crowd.show();
    },
  };
}
