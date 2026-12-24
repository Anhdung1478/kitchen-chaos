import { Group, Scene, type Object3D } from "three";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setStackCounts } from "../cookware/stacks";
import { buildLevel, type LevelView } from "../environments/level-builder";
import { findWaterPlanes } from "../environments/water-plane";
import { triangleCount } from "../geometry";
import { createChef } from "../animation/chef-rig";
import { MAX_FIRES } from "../fx/flames";
import { createFxSystem } from "../fx/fx-system";
import { FX_LOOP_KINDS } from "../fx/kinds";
import { hostConsole } from "../host-console";
import { createPrng } from "../prng";
import {
  ALL_MODEL_KEYS,
  CHEF_IDS,
  LEVEL_THEMES,
  VEHICLE_IDS,
  WALKER_LOOKS,
  parseModelKey,
  type LevelTheme,
  type ModelKey,
} from "../keys";
import { createRendererKit, type RendererKit } from "../kit";
import { createOverlayLayer } from "../overlays/overlay-layer";
import { THEME_SHAPES } from "../stations/tiles";
import { isDynamic } from "../meta";
import { BUDGETS } from "../style/proportions";
import { captureConsole, measure } from "../testing/model-assertions";
import { createTextFx } from "../text/text-fx";
import { fixtureLayout, frameStats } from "./helpers";

const console_ = captureConsole();
let kit: RendererKit;
beforeAll(() => {
  kit = createRendererKit();
});
afterAll(() => {
  kit.dispose();
  console_.restore();
});

/** How many water planes the environment (or level) of `theme` may have; a model that is no environment has none. */
function expectPlanes(count: number, theme: LevelTheme | null, name: string): void {
  const around = theme === null ? "ground" : THEME_SHAPES[theme].surroundings;
  if (around === "ground") expect(count, `${name} water planes`).toBe(0);
  else if (around === "water") expect(count, `${name} water planes`).toBe(1);
  else expect(count, `${name} water planes`).toBeLessThanOrEqual(1);
}

const reportOn =
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.[
    "KC_BUDGET_REPORT"
  ] !== undefined;
const rows: string[] = [];
const note = (line: string): void => {
  rows.push(line);
};

type BudgetKey = keyof typeof BUDGETS;
function budgetOf(key: ModelKey): BudgetKey {
  if (key === "tile:gangplank") return "gangplank";
  const parsed = parseModelKey(key);
  if (parsed === null) throw new Error(key);
  return parsed.family;
}

function variantFor(key: ModelKey) {
  const parsed = parseModelKey(key);
  if (parsed?.family !== "env") return undefined;
  return { theme: parsed.theme, layout: fixtureLayout(parsed.theme) };
}

/** Triangles and draw calls of each outermost dynamic subtree of `object` (water, a stack group), every part switched on. */
function liveParts(object: Object3D): { name: string; drawCalls: number; triangles: number }[] {
  const parts: { name: string; drawCalls: number; triangles: number }[] = [];
  const walk = (o: Object3D): void => {
    if (isDynamic(o)) {
      const wasVisible = o.visible;
      o.visible = true;
      parts.push({ name: o.name, ...frameStats(o) });
      o.visible = wasVisible;
      return;
    }
    for (const child of o.children) walk(child);
  };
  walk(object);
  return parts;
}

describe("budgets: every model is within its family", () => {
  it.each(ALL_MODEL_KEYS)("%s", (key) => {
    const budget = BUDGETS[budgetOf(key)];
    const object = kit.registry.createSync(key, variantFor(key));
    const m = measure(object);
    // A water plane (water, or a sky or lava drawn the same way) has a budget of its own (51,200 triangles at high,
    // 2 at low): the environment budget leaves its triangles out, its draw call stays in. A kitchen on the ground
    // has none, the floating restaurant has one, a sky or lava kitchen may.
    const planes = findWaterPlanes(object);
    const parsed = parseModelKey(key);
    const theme = parsed?.family === "env" ? parsed.theme : null;
    expectPlanes(planes.length, theme, key);
    const waterTriangles = planes.reduce((sum, plane) => sum + triangleCount(plane.geometry), 0);
    const triangles = m.triangles - waterTriangles;
    note(
      `${key.padEnd(40)} ${String(triangles).padStart(7)} tri ${String(m.drawCalls).padStart(3)} calls`,
    );
    expect(waterTriangles, `${key} water triangles`).toBeLessThanOrEqual(51_200);
    if (budget.triangles !== null)
      expect(triangles, `${key} triangles`).toBeLessThanOrEqual(budget.triangles);
    expect(m.drawCalls, `${key} draw calls`).toBeLessThanOrEqual(budget.drawCalls);
  });

  it("keeps each live stack of a station within 3,500 triangles and 4 draw calls", () => {
    for (const type of ["plate-stack", "bowl-stack", "dirty-return", "sink"]) {
      const object = kit.registry.createSync(`station:${type}`);
      setStackCounts(object, { plates: 99, bowls: 99 });
      const parts = liveParts(object);
      // Every one of these stations has live stack parts; a lost markDynamic would otherwise run no assertion.
      expect(parts.length, `${type} dynamic parts`).toBeGreaterThan(0);
      for (const part of parts) {
        expect(part.triangles, `${type} ${part.name} live triangles`).toBeLessThanOrEqual(3500);
        expect(part.drawCalls, `${type} ${part.name} live draw calls`).toBeLessThanOrEqual(4);
      }
    }
  });
});

describe("budgets: levels", () => {
  it.each(LEVEL_THEMES)("%s meets the static limits", (id) => {
    const level = buildLevel(kit, fixtureLayout(id));
    const budget = BUDGETS.levelStatic;
    note(
      `level ${id.padEnd(34)} ${String(level.stats.triangles).padStart(7)} tri ${String(level.stats.drawCalls).padStart(3)} calls`,
    );
    expect(level.stats.triangles).toBeLessThanOrEqual(budget.triangles ?? Infinity);
    expect(level.stats.drawCalls).toBeLessThanOrEqual(budget.drawCalls);
    level.dispose();
  });

  it("builds every level with its real environment, not a blockout", () => {
    for (const id of LEVEL_THEMES) expect(kit.registry.isBlockout(`env:${id}`), id).toBe(false);
  });
});

/** As much on the move as a stage can have: crowds, cars, planks, and a heavy eruption. */
function moveEverything(level: LevelView): void {
  const at = (i: number) => ({ x: 1.5 + (i % 12), y: 1.5 + (i % 7) });
  level.setWalkers(
    Array.from({ length: 9 }, (_, i) => ({
      look: WALKER_LOOKS[i % 3] ?? "shopper",
      ...at(i),
      angle: 0,
      walked: i,
    })),
  );
  level.setCars(
    Array.from({ length: 4 }, (_, i) => ({
      vehicle: VEHICLE_IDS[i % 2] ?? "van",
      ...at(i),
      angle: 0,
    })),
  );
  level.setCarWarnings([true, true]);
  level.setPlanks(Array.from({ length: 4 }, () => ({ angle: 0, joined: false, warning: true })));
  level.setEruption({
    rumble: 1,
    shadows: Array.from({ length: 10 }, (_, i) => ({ ...at(i), grown: 0.9 })),
    fires: Array.from({ length: 40 }, (_, i) => at(i)),
  });
}

describe("budgets: a busy frame", () => {
  // Every level, the whole frame: the floating restaurant's water plane (left out of the static stats) counts here.
  it.each(LEVEL_THEMES)("%s stays within 140 draw calls and 300,000 triangles", (id) => {
    const scene = new Scene();
    const level = buildLevel(kit, fixtureLayout(id));
    scene.add(level.root);
    moveEverything(level);
    const chefs = CHEF_IDS.slice(0, 4).map((id, i) => {
      const chef = createChef(kit, id, { slot: i as 0 | 1 | 2 | 3 });
      chef.root.position.set(3 + i, 0, 4);
      scene.add(chef.root);
      return chef;
    });
    const itemKeys = ALL_MODEL_KEYS.filter((k) => {
      const family = parseModelKey(k)?.family;
      return (
        family === "ingredient" ||
        family === "filled-bread" ||
        family === "plated-bread" ||
        family === "dish" ||
        family === "container" ||
        family === "cookware"
      );
    });
    const next = createPrng(2026);
    const items = new Group();
    for (let i = 0; i < 40; i += 1) {
      const key = itemKeys[Math.floor(next() * itemKeys.length)];
      if (key === undefined) throw new Error("no item key");
      const item = kit.registry.createSync(key);
      item.position.set(2 + next() * 10, 0.7, 2 + next() * 5);
      items.add(item);
    }
    scene.add(items);
    const fx = createFxSystem(kit);
    scene.add(fx.root);
    for (const kind of FX_LOOP_KINDS) fx.loop(kind, { x: 6, y: 0.7, z: 4 });
    const text = createTextFx(kit);
    scene.add(text.root);
    text.scorePopup({ x: 5, y: 1, z: 4 }, 120, { combo: 3 });
    text.countdown(3);
    const overlays = createOverlayLayer(kit);
    scene.add(overlays.root);
    overlays.setRing("a", { x: 4, y: 1, z: 4 }, { kind: "cook", progress: 0.5 });
    overlays.setWarning("a", { x: 4, y: 1.3, z: 4 });
    for (let i = 0; i < 60; i += 1) {
      for (const chef of chefs)
        chef.update(1 / 60, {
          speed: 3,
          dashing: false,
          activity: "none",
          carrying: false,
          connected: true,
        });
      kit.update(1 / 60, null);
    }
    const stats = frameStats(scene);
    note(
      `frame ${id.padEnd(20)} (level, 4 chefs, 40 items, fx, text, overlays) ${stats.triangles} tri ${stats.drawCalls} calls`,
    );
    expect(stats.drawCalls).toBeLessThanOrEqual(BUDGETS.frame.drawCalls);
    expect(stats.triangles).toBeLessThanOrEqual(BUDGETS.frame.triangles ?? Infinity);
    expect(fx.stats().live).toBeGreaterThan(0);
    expect(items.children).toHaveLength(40);
    expectPlanes(findWaterPlanes(scene).length, id, id);
    level.dispose();
  });

  it("stays within the budget on a volcano where everything burns that can", () => {
    // A kit of its own: its clock moves the lamps and lava of the frames above.
    const own = createRendererKit();
    const scene = new Scene();
    const level = buildLevel(own, fixtureLayout("volcano-rim"));
    scene.add(level.root);
    moveEverything(level);
    const fx = createFxSystem(own);
    scene.add(fx.root);
    own.update(1 / 60, null);
    const before = frameStats(scene);
    // As many fires as are ever drawn; no stage has so many places that can burn.
    for (let i = 0; i < MAX_FIRES; i += 1)
      fx.loop("flames", { x: 1 + (i % 12), y: 0.7, z: 1 + (i % 7) });
    for (let i = 0; i < 120; i += 1) own.update(1 / 60, null);
    const ablaze = frameStats(scene);
    note(`${MAX_FIRES} fires add ${ablaze.triangles - before.triangles} tri to the volcano`);
    // The flames, their sparks and their smoke, each in one draw call.
    expect(ablaze.drawCalls - before.drawCalls).toBeLessThanOrEqual(3);
    // 145,000 triangles were measured in a match on the last stage, with 25 fires among them.
    expect(ablaze.triangles - before.triangles).toBeGreaterThan(MAX_FIRES * 700);
    expect(ablaze.triangles - before.triangles).toBeLessThan(75_000);
    level.dispose();
    own.dispose();
  });

  it("keeps the effects within their own draw-call budget", () => {
    const roots = [createFxSystem(kit).root, createTextFx(kit).root, createOverlayLayer(kit).root];
    let drawables = 0;
    for (const root of roots) {
      root.traverse((o) => {
        if ("isMesh" in o || "isPoints" in o) drawables += 1;
      });
    }
    expect(drawables).toBeLessThanOrEqual(BUDGETS.effects.drawCalls);
  });

  it("prints the measurements only on request, and stays silent otherwise", () => {
    expect(console_.warnings).toEqual([]);
    if (reportOn) {
      console_.restore();
      hostConsole.log(rows.join("\n"));
    }
  });
});
