import { listLevels, UPCOMING_LEVELS } from "@kc/game-content";
import { OrthographicCamera, Scene } from "three";
import { describe, expect, it } from "vitest";
import { createRendererKit } from "../../kit";
import { captureConsole } from "../../testing/model-assertions";
import { DEFAULT_GALLERY_PARAMS, type GalleryParams } from "../params";
import { STAGE_SECONDS, STAGES, view } from "./sky-balloons.view";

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

async function show(params: Partial<GalleryParams>) {
  const kit = createRendererKit();
  const scene = new Scene();
  const bounds = await view.build({
    kit,
    scene,
    camera: new OrthographicCamera(),
    params: { ...DEFAULT_GALLERY_PARAMS, ...params },
    addLabel: () => undefined,
  });
  return { kit, scene, bounds };
}

describe("the sky-balloons view", () => {
  it("builds silently and moves its things as time passes", async () => {
    const console_ = captureConsole();
    const { kit, scene, bounds } = await show({});
    expect(bounds.isEmpty()).toBe(false);
    const first = state(scene);
    for (let i = 0; i < 330; i += 1) kit.update(1 / 60, null);
    expect(state(scene)).not.toBe(first);
    kit.dispose();
    console_.restore();
    expect(console_.warnings).toEqual([]);
  });

  // One test for each: a stage takes a moment to build.
  it.each(STAGES.map((stage, i) => [stage.id, stage, i] as const))(
    "shows %s as the content has it, chosen by the time",
    async (id, stage, i) => {
      const level = [...listLevels(), ...UPCOMING_LEVELS].find((l) => l.id === id);
      if (level === undefined) throw new Error(`no level ${id}`);
      expect(stage.rows).toEqual(level.grid);
      expect(stage.crates).toEqual(level.crates);
      const planks = level.environment.find((e) => e.id === "turning-planks");
      expect(planks).toMatchObject({ restSeconds: stage.rest, planks: stage.planks });
      const { kit, bounds } = await show({ t: i * STAGE_SECONDS + 1 });
      expect([bounds.max.x, bounds.max.z]).toEqual([stage.rows[0]?.length, stage.rows.length]);
      kit.dispose();
    },
  );

  it("shows all five stages of the chapter", () => {
    const chapter = [...listLevels(), ...UPCOMING_LEVELS].filter((l) => l.theme === "sky-balloons");
    expect(STAGES.map((s) => s.id).sort()).toEqual(chapter.map((l) => l.id).sort());
  });

  it("shows the plank by itself, and the first balloon close", async () => {
    for (const key of ["prop:turning-plank", "env:sky-balloons"]) {
      const { kit, scene, bounds } = await show({ keys: [key] });
      expect(bounds.isEmpty()).toBe(false);
      expect(scene.children.length).toBeGreaterThan(0);
      kit.dispose();
    }
  });
});
