import { OrthographicCamera, Scene } from "three";
import { describe, expect, it } from "vitest";
import { createRendererKit } from "../../kit";
import { captureConsole } from "../../testing/model-assertions";
import { DEFAULT_GALLERY_PARAMS } from "../params";
import { view } from "./sky-balloons.view";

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

describe("the sky-balloons view", () => {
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
    for (let i = 0; i < 200; i += 1) kit.update(1 / 60, null);
    expect(state(scene)).not.toBe(first);
    kit.dispose();
    console_.restore();
    expect(console_.warnings).toEqual([]);
  });
});
