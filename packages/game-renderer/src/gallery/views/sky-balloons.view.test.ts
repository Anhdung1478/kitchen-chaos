import { listLevels, UPCOMING_LEVELS } from "@kc/game-content";
import { OrthographicCamera, Scene } from "three";
import { describe, expect, it } from "vitest";
import { layoutFromAscii } from "../../environments/ascii-layout";
import { BALLOON, balloonSpots } from "../../environments/sky-balloons/balloon";
import { findBaskets } from "../../environments/sky-balloons/baskets";
import { createRendererKit } from "../../kit";
import { getModelMeta } from "../../meta";
import { CAMERA_ELEVATION_DEG } from "../../scene/camera";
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
      const { kit, scene, bounds } = await show({ t: i * STAGE_SECONDS + 1 });
      expect([bounds.max.x, bounds.max.z]).toEqual([stage.rows[0]?.length, stage.rows.length]);
      // No two stages have their planks at the same places.
      const pivots = (scene.getObjectByName("movers")?.children ?? [])
        .filter((o) => getModelMeta(o)?.key === "prop:turning-plank")
        .map((o) => ({ x: o.position.x - 0.5, y: o.position.z - 0.5 }));
      expect(pivots).toEqual(stage.planks.map((p) => p.pivot));
      kit.dispose();
    },
  );

  it("shows all five stages of the chapter", () => {
    const chapter = [...listLevels(), ...UPCOMING_LEVELS].filter((l) => l.theme === "sky-balloons");
    expect(STAGES.map((s) => s.id).sort()).toEqual(chapter.map((l) => l.id).sort());
  });

  it("shows the plank by itself: both lengths in three states", async () => {
    const { kit, scene, bounds } = await show({ keys: ["prop:turning-plank"] });
    const shown = scene.children.filter((o) => getModelMeta(o)?.key === "prop:turning-plank");
    expect(shown).toHaveLength(6);
    for (const plank of shown) expect(bounds.containsPoint(plank.position)).toBe(true);
    kit.dispose();
  });

  it("frames the left balloon of the first stage, whole", async () => {
    const { kit, bounds } = await show({ keys: ["env:sky-balloons"] });
    const [stage] = STAGES;
    if (stage === undefined) throw new Error("no stage");
    const layout = layoutFromAscii("sky-balloons", stage.rows, stage.crates);
    const spot = balloonSpots(layout, findBaskets(layout)).find((s) => s.side === "left");
    if (spot === undefined) throw new Error("no balloon on the left");
    const [x, y, z] = spot.ring;
    // The floor row that shows where its load ring does.
    const row = z - y / Math.tan((CAMERA_ELEVATION_DEG * Math.PI) / 180);
    expect(bounds.min.x).toBeLessThan(x - BALLOON.width / 2);
    expect(bounds.max.x).toBeGreaterThan(x + BALLOON.width / 2);
    expect(bounds.min.z).toBeLessThan(row - BALLOON.rows);
    expect(bounds.max.z).toBeGreaterThan(row);
    kit.dispose();
  });
});
