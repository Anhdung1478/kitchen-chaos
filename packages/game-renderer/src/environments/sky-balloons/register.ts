import { Group, Mesh, type Object3D } from "three";
import { bakeParts, type PartSpec } from "../../geometry.js";
import { markDynamic, setModelMeta } from "../../meta.js";
import type { ModelContext, ModelRegistry } from "../../registry.js";
import { createSkyBalloonsEnv } from "./env.js";
import { COLORS } from "./palette.js";

const box = (
  size: readonly [number, number, number],
  color: number,
  position: readonly [number, number, number],
): PartSpec => ({
  shape: { kind: "roundedBox", size, radius: 0.01, segments: 1 },
  color,
  position,
});

/**
 * A plain block plank. Its origin is the centre of the pivot tile and it points along +x. "deck" is one unit long from
 * x 0 to 1: movers.ts scales and shifts it to the plank's tiles. "stop" closes the far end while the plank joins
 * nothing, "lamp" sits on the pivot.
 */
function turningPlank(ctx: ModelContext): Object3D {
  const { kit } = ctx;
  const root = new Group();
  root.name = ctx.key;
  const mesh = (id: string, name: string, parts: () => PartSpec[], lit = false): Mesh => {
    const made = new Mesh(
      kit.geometries.get(`prop:turning-plank|${id}`, () => bakeParts(parts())),
      lit ? kit.materials.unlit : kit.materials.matte,
    );
    made.name = name;
    made.castShadow = !lit;
    made.receiveShadow = true;
    markDynamic(made);
    root.add(made);
    return made;
  };
  mesh("deck", "deck", () => [
    box([1, 0.1, 0.9], COLORS.wood, [0.5, -0.05, 0]),
    box([1, 0.05, 0.05], COLORS.rail, [0.5, 0.2, -0.45]),
    box([1, 0.05, 0.05], COLORS.rail, [0.5, 0.2, 0.45]),
  ]);
  mesh("stop", "stop", () => [box([0.06, 0.25, 0.9], COLORS.rail, [0, 0.13, 0])]);
  mesh("pivot", "pivot", () => [box([0.2, 0.3, 0.2], COLORS.iron, [0, 0.1, -0.5])]);
  const lamp = mesh("lamp", "lamp", () => [box([0.14, 0.14, 0.14], COLORS.lamp, [0, 0, 0])], true);
  lamp.position.set(0, 0.34, -0.5);
  setModelMeta(root, {
    key: ctx.key,
    family: "prop",
    blockout: false,
    anchors: {},
    footprint: [1, 0.6],
  });
  return root;
}

/** "env:sky-balloons" (fresh for each layout) and "prop:turning-plank". */
export function registerSkyBalloons(registry: ModelRegistry): void {
  registry.register("env:sky-balloons", createSkyBalloonsEnv, { replace: true, mode: "fresh" });
  registry.register("prop:turning-plank", turningPlank, { replace: true, mode: "template" });
}
