import { Scene, type BufferGeometry, type Material, type Object3D, type Texture } from "three";
import { afterAll, describe, expect, it } from "vitest";
import { createChef } from "../animation/chef-rig";
import { buildLevel } from "../environments/level-builder";
import { createFxSystem } from "../fx/fx-system";
import { FX_BURST_KINDS, FX_LOOP_KINDS } from "../fx/kinds";
import { ALL_MODEL_KEYS, CHEF_IDS, LEVEL_THEMES, parseModelKey } from "../keys";
import { createRendererKit } from "../kit";
import { createOverlayLayer } from "../overlays/overlay-layer";
import { createTargetHighlight } from "../overlays/highlight";
import { createIconStage } from "../scene/icon-stage";
import { createLightingRig } from "../scene/lighting";
import { captureConsole } from "../testing/model-assertions";
import { createTextFx } from "../text/text-fx";
import { collectResources, fixtureLayout, type Resources } from "./helpers";

const console_ = captureConsole();
afterAll(() => console_.restore());

describe("disposal: kit.dispose() releases everything exactly once", () => {
  it(
    "fires dispose once on every reachable geometry, material and texture",
    { timeout: 60_000 },
    () => {
      const kit = createRendererKit();
      const scene = new Scene();
      const roots: Object3D[] = [];
      const keep = (o: Object3D): void => {
        roots.push(o);
        scene.add(o);
      };

      // Every key, twice (templates and fresh models).
      for (const key of ALL_MODEL_KEYS) {
        const parsed = parseModelKey(key);
        const variant =
          parsed?.family === "env"
            ? { theme: parsed.theme, layout: fixtureLayout(parsed.theme) }
            : undefined;
        keep(kit.registry.createSync(key, variant));
        keep(kit.registry.createSync(key, variant));
      }
      for (const id of LEVEL_THEMES) keep(buildLevel(kit, fixtureLayout(id)).root);
      const fx = createFxSystem(kit);
      keep(fx.root);
      for (const kind of FX_LOOP_KINDS) fx.loop(kind, { x: 1, y: 0.7, z: 1 });
      for (const kind of FX_BURST_KINDS) fx.burst(kind, { x: 2, y: 0.7, z: 2 });
      const text = createTextFx(kit);
      keep(text.root);
      text.scorePopup({ x: 3, y: 1, z: 3 }, 50, { combo: 2 });
      text.countdown(3);
      const overlays = createOverlayLayer(kit);
      keep(overlays.root);
      overlays.setRing("r", { x: 1, y: 1, z: 1 }, { kind: "burn", progress: 0.4 });
      overlays.setWarning("w", { x: 2, y: 1, z: 1 });
      const highlight = createTargetHighlight(kit);
      keep(highlight.root);
      highlight.setTarget(kit.registry.createSync("station:stove"));
      const rig = createLightingRig(kit, "starter-kitchen");
      keep(rig.root);
      const chefs = CHEF_IDS.slice(0, 4).map((id) => createChef(kit, id));
      for (const chef of chefs) keep(chef.root);
      const stage = createIconStage(kit);
      stage.frame(kit.registry.createSync("dish:ramen"));
      roots.push(stage.scene);

      for (let i = 0; i < 120; i += 1) kit.update(1 / 60, null);
      for (const chef of chefs) {
        chef.update(1 / 60, {
          speed: 2,
          dashing: false,
          activity: "chop",
          carrying: false,
          connected: true,
        });
      }

      const found: Resources = { geometries: new Set(), materials: new Set(), textures: new Set() };
      for (const root of roots) collectResources(root, found);
      expect(found.geometries.size).toBeGreaterThan(100);
      expect(found.materials.size).toBeGreaterThan(5);

      const fired = new Map<BufferGeometry | Material | Texture, number>();
      for (const resource of [...found.geometries, ...found.materials, ...found.textures]) {
        fired.set(resource, 0);
        resource.addEventListener("dispose", () => {
          fired.set(resource, (fired.get(resource) ?? 0) + 1);
        });
      }

      kit.dispose();

      const wrong = [...fired].filter(([, count]) => count !== 1);
      expect(
        wrong.map(([r, count]) => `${r.constructor.name} ${r.name || r.uuid}: ${count}`),
      ).toEqual([]);

      const geometries = kit.geometries.stats();
      const materials = kit.materials.stats();
      expect(geometries.disposed).toBe(geometries.created);
      expect(materials.disposed).toBe(materials.created);

      const after = [...fired.values()].reduce((a, b) => a + b, 0);
      kit.dispose();
      expect(kit.geometries.stats()).toEqual(geometries);
      expect(kit.materials.stats()).toEqual(materials);
      expect([...fired.values()].reduce((a, b) => a + b, 0)).toBe(after);
      expect(kit.disposed).toBe(true);
      expect(console_.warnings).toEqual([]);
    },
  );
});
