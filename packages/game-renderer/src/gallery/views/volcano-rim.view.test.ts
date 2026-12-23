import { OrthographicCamera, Scene, type InstancedMesh } from "three";
import { describe, expect, it } from "vitest";
import { createRendererKit } from "../../kit";
import { captureConsole } from "../../testing/model-assertions";
import { DEFAULT_GALLERY_PARAMS } from "../params";
import { view } from "./volcano-rim.view";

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

describe("the volcano-rim view", () => {
  it.each([
    ["the crater kitchen", null],
    ["the lava river", ["env:volcano-rim"]],
  ] as const)("builds %s silently and moves its things as time passes", async (_name, keys) => {
    const console_ = captureConsole();
    const kit = createRendererKit();
    const scene = new Scene();
    const bounds = await view.build({
      kit,
      scene,
      camera: new OrthographicCamera(),
      params: { ...DEFAULT_GALLERY_PARAMS, keys },
      addLabel: () => undefined,
    });
    expect(bounds.isEmpty()).toBe(false);
    const first = state(scene);
    for (let i = 0; i < 200; i += 1) kit.update(1 / 60, null);
    expect(state(scene)).not.toBe(first);
    kit.dispose();
    console_.restore();
    expect(console_.warnings).toEqual([]);
  });

  it("shows the hazards side by side at fixed moments", async () => {
    const kit = createRendererKit();
    const scene = new Scene();
    await view.build({
      kit,
      scene,
      camera: new OrthographicCamera(),
      params: { ...DEFAULT_GALLERY_PARAMS, keys: ["hazard:shadow"] },
      addLabel: () => undefined,
    });
    const count = (name: string): number =>
      (scene.getObjectByName(name) as InstancedMesh | undefined)?.count ?? 0;
    expect(count("shadow-ring")).toBe(5);
    expect(count("hazard:ember")).toBe(3);
    expect(count("hazard:floor-fire")).toBe(2);
    kit.dispose();
  });
});
