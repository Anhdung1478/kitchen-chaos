import { listLevels, UPCOMING_LEVELS } from "@kc/game-content";
import { OrthographicCamera, Scene } from "three";
import { describe, expect, it } from "vitest";
import { createRendererKit } from "../../kit";
import { captureConsole } from "../../testing/model-assertions";
import { DEFAULT_GALLERY_PARAMS } from "../params";
import { CRATES, STAGES, view } from "./busy-street.view";

/** Where everything under the scene is and whether it shows. */
function state(scene: Scene): string {
  scene.updateMatrixWorld(true);
  const lines: string[] = [];
  scene.traverse((o) => {
    const instances: unknown = (o as { instanceMatrix?: { array: unknown } }).instanceMatrix?.array;
    lines.push(`${o.visible} ${o.matrixWorld.elements.join()} ${String(instances ?? "")}`);
  });
  return lines.join(";");
}

describe("the busy-street view", () => {
  it("shows the stages as the game has them", () => {
    const levels = [...listLevels(), ...UPCOMING_LEVELS].filter((l) => l.theme === "busy-street");
    expect(levels.map((l) => l.id)).toEqual(Object.keys(STAGES));
    for (const level of levels) {
      const stage = STAGES[level.id as keyof typeof STAGES];
      expect(stage.rows, level.id).toEqual(level.grid);
      for (const [letter, food] of Object.entries(level.crates))
        expect(CRATES[letter], `${level.id} ${letter}`).toBe(food);
      const walkers = level.environment.flatMap((e) => (e.id === "walkers" ? e.routes : []));
      expect(stage.routes, level.id).toEqual(
        walkers.map((route) => {
          const [from, to] = [route.path[0], route.path[route.path.length - 1]];
          return {
            from: [from?.x, from?.y],
            to: [to?.x, to?.y],
            every: route.everySeconds,
            offset: route.offsetSeconds,
            looks: route.looks,
          };
        }),
      );
      const lanes = level.environment.flatMap((e) => (e.id === "cars" ? e.lanes : []));
      expect(stage.lanes, level.id).toEqual(
        lanes.map(({ axis, at, direction, vehicle, everySeconds, offsetSeconds }) => ({
          axis,
          at,
          direction,
          vehicle,
          every: everySeconds,
          offset: offsetSeconds,
        })),
      );
    }
  });

  it("builds silently and moves its things as time passes", async () => {
    const console_ = captureConsole();
    const kit = createRendererKit();
    const scene = new Scene();
    const bounds = await view.build({
      kit,
      scene,
      camera: new OrthographicCamera(),
      params: DEFAULT_GALLERY_PARAMS,
      addLabel: () => undefined,
    });
    expect(bounds.isEmpty()).toBe(false);
    const first = state(scene);
    // The first walker comes in after 5.3 seconds, the first van after 6.
    for (let i = 0; i < 400; i += 1) kit.update(1 / 60, null);
    expect(state(scene)).not.toBe(first);
    kit.dispose();
    console_.restore();
    expect(console_.warnings).toEqual([]);
  });
});
