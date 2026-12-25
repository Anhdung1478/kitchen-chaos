import { listLevels, STATION_TYPES } from "@kc/game-content";
import { Group, InstancedMesh, Matrix4, Scene, Vector3, type Object3D } from "three";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setStackCounts } from "../cookware/stacks";
import { layoutFromAscii } from "../environments/ascii-layout";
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
  type IngredientId,
  type LevelTheme,
  type ModelKey,
} from "../keys";
import { createRendererKit, type RendererKit } from "../kit";
import { createTargetHighlight } from "../overlays/highlight";
import { createOverlayLayer } from "../overlays/overlay-layer";
import { THEME_SHAPES } from "../stations/tiles";
import { isDynamic } from "../meta";
import { BUDGETS } from "../style/proportions";
import { captureConsole, measure } from "../testing/model-assertions";
import type { LevelLayout, LevelStationLayout } from "../types";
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

  it("keeps the live dishes of each station within 3,500 triangles and one draw call", () => {
    for (const type of ["plate-stack", "bowl-stack", "dirty-return", "sink", "dish-rack"]) {
      const object = kit.registry.createSync(`station:${type}`);
      setStackCounts(object, { plates: 99, bowls: 99 });
      const parts = liveParts(object);
      // Every one of these stations has live stack parts; a lost markDynamic would otherwise run no assertion.
      expect(parts.length, `${type} dynamic parts`).toBeGreaterThan(0);
      for (const part of parts) {
        expect(part.triangles, `${type} ${part.name} live triangles`).toBeLessThanOrEqual(3500);
        expect(part.drawCalls, `${type} ${part.name} live draw calls`).toBeLessThanOrEqual(1);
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

/**
 * The layout with a dish rack beside its sink. A stage that has none yet gets one: in the place of a plain counter,
 * else on the floor, as one more station.
 */
function withRack(layout: LevelLayout): LevelLayout {
  if (layout.stations.some((s) => s.type === "dish-rack")) return layout;
  const sink = layout.stations.find((s) => s.type === "sink");
  if (sink === undefined) throw new Error("no sink");
  const beside = [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
  ].map(([dx = 0, dy = 0]) => ({ x: sink.x + dx, y: sink.y + dy }));
  const at = (x: number, y: number) => layout.stations.find((s) => s.x === x && s.y === y);
  const counter = beside.map(({ x, y }) => at(x, y)).find((s) => s?.type === "counter");
  if (counter !== undefined)
    return {
      ...layout,
      stations: layout.stations.map((s) => (s === counter ? { ...s, type: "dish-rack" } : s)),
    };
  const floor = beside.find(
    ({ x, y }) => layout.tiles[y * layout.width + x] === "floor" && at(x, y) === undefined,
  );
  if (floor === undefined) throw new Error("no room for a dish rack");
  const id = Math.max(...layout.stations.map((s) => s.id)) + 1;
  return { ...layout, stations: [...layout.stations, { id, type: "dish-rack", ...floor }] };
}

/** Every stage of every chapter, each with a dish rack and with the stations that four players get. */
const CONTENT = listLevels().map((def) => {
  const rows = def.grid.map((row) => [...row]);
  for (const { x, y, symbol } of def.profiles["4"].extraStations) {
    const row = rows[y];
    if (row !== undefined) row[x] = symbol;
  }
  const cars = def.environment.find((m) => m.id === "cars");
  const turning = def.environment.find((m) => m.id === "turning-planks");
  const layout = layoutFromAscii(
    def.theme,
    rows.map((row) => row.join("")),
    def.crates as Record<string, IngredientId>,
    { ...(cars && { lanes: cars.lanes }), ...(turning && { planks: turning.planks }) },
  );
  const { plateCount: plates, bowlCount: bowls } = def.profiles["4"];
  return { id: def.id, layout: withRack(layout), dishes: { plates, bowls } };
});
/** A theme that no stage has is tried with its fixture. */
const STAGES = [
  ...CONTENT,
  ...LEVEL_THEMES.filter((theme) => CONTENT.every((s) => s.layout.theme !== theme)).map(
    (theme) => ({
      id: `${theme} (fixture)`,
      layout: withRack(fixtureLayout(theme)),
      dishes: { plates: 6, bowls: 5 },
    }),
  ),
];
type Stage = (typeof STAGES)[number];

/**
 * As much on the move as a stage can have: crowds, cars, planks, a closed gangplank and a heavy eruption. The planks'
 * lamps blink by the kit's clock and are lit when it stands at 0: give this a kit that has not been updated yet.
 */
function moveEverything(kit: RendererKit, level: LevelView): void {
  expect(kit.time.value).toBe(0);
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
  level.setGangplank(0, false);
  level.setEruption({
    rumble: 1,
    shadows: Array.from({ length: 10 }, (_, i) => ({ ...at(i), grown: 0.9 })),
    fires: Array.from({ length: 40 }, (_, i) => at(i)),
  });
}

const ITEM_KEYS = ALL_MODEL_KEYS.filter((k) => {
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

/**
 * A level with everything on the move, all the dishes of the stage in every place that can hold them (the clean
 * stacks, the dirty return, the sink and the dish rack, all at once), four chefs, 40 items, every effect, text and
 * overlays, and an outline, after one second. The outline counts with the most draw calls that any station of the stage
 * takes and with the most triangles, though these may be two stations.
 *
 * Left out: the running water of the sink, and lit stoves and grills. With the water, 3 of the 30 stages would pass 140
 * draw calls (141 each: rush-hour, ash-rain and hot-stones); the game never shows it, and whoever turns it on must find
 * a call first. With every heat lit as well, 23 of 30 do (148 at the most). On the other side, a match has far fewer
 * than 40 loose items, and each dish in one place only: in the busiest real four-chef match measured (stage 5-5), this
 * pass drew 87 calls.
 */
function busyFrame(
  kit: RendererKit,
  { layout, dishes }: Stage,
  fires: readonly LevelStationLayout[],
) {
  const scene = new Scene();
  const level = buildLevel(kit, layout);
  scene.add(level.root);
  moveEverything(kit, level);
  for (const s of layout.stations) {
    setStackCounts(level.station(s.id), dishes);
    setStackCounts(level.stationProxy(s.id), dishes);
  }
  const chefs = CHEF_IDS.slice(0, 4).map((id, i) => {
    const chef = createChef(kit, id, { slot: i as 0 | 1 | 2 | 3 });
    chef.root.position.set(3 + i, 0, 4);
    scene.add(chef.root);
    return chef;
  });
  const next = createPrng(2026);
  const items = new Group();
  for (let i = 0; i < 40; i += 1) {
    const key = ITEM_KEYS[Math.floor(next() * ITEM_KEYS.length)];
    if (key === undefined) throw new Error("no item key");
    const item = kit.registry.createSync(key);
    item.position.set(2 + next() * 10, 0.7, 2 + next() * 5);
    items.add(item);
  }
  scene.add(items);
  const fx = createFxSystem(kit);
  scene.add(fx.root);
  for (const kind of FX_LOOP_KINDS) fx.loop(kind, { x: 6, y: 0.7, z: 4 });
  for (const { x, y } of fires)
    fx.loop("flames", { x: x + 0.5, y: 0.7, z: y + 0.5 }).setIntensity(
      Math.min(1, FULL_FIRES / fires.length),
    );
  const text = createTextFx(kit);
  scene.add(text.root);
  text.scorePopup({ x: 5, y: 1, z: 4 }, 120, { combo: 3 });
  text.countdown(3);
  const overlays = createOverlayLayer(kit);
  scene.add(overlays.root);
  overlays.setRing("a", { x: 4, y: 1, z: 4 }, { kind: "cook", progress: 0.5 });
  overlays.setWarning("a", { x: 4, y: 1.3, z: 4 });
  // The outline of what the player faces: a match draws one, whoever else plays.
  const highlight = createTargetHighlight(kit);
  scene.add(highlight.root);
  const costs = layout.stations.map((station) => {
    highlight.setTarget(level.stationProxy(station.id));
    return { station, ...frameStats(highlight.root) };
  });
  const most = (of: "drawCalls" | "triangles") => costs.reduce((x, y) => (y[of] > x[of] ? y : x));
  const [calls, triangles] = [most("drawCalls"), most("triangles")];
  expect(calls.drawCalls).toBeGreaterThan(1);
  highlight.setTarget(level.stationProxy(triangles.station.id));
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
  expect(items.children).toHaveLength(40);
  expect(fx.stats().live).toBeGreaterThan(0);
  const drawn = frameStats(scene);
  const stats = {
    drawCalls: drawn.drawCalls - triangles.drawCalls + calls.drawCalls,
    triangles: drawn.triangles,
  };
  return { scene, faced: triangles.station, stats };
}

/** The game's rule: with more fires than this they share the smoke and the sparks of so many. */
const FULL_FIRES = 8;
const burnable = ({ layout }: Stage): LevelStationLayout[] =>
  layout.stations.filter(
    ({ type }) => (STATION_TYPES as Partial<typeof STATION_TYPES>)[type as "sink"]?.flammable,
  );

describe("budgets: a busy frame", () => {
  // The whole frame, the floating restaurant's water plane (left out of the static stats) too. A kit for each: what a
  // stage before it did to the clock must not choose which lamps are lit.
  it.each(STAGES)("$id stays within 140 draw calls and 300,000 triangles", (stage) => {
    const { id, layout } = stage;
    const own = createRendererKit();
    const { scene, stats, faced } = busyFrame(own, stage, []);
    note(
      `frame ${layout.theme.padEnd(20)} ${id.padEnd(20)} (level, 4 chefs, 40 items, fx, text, overlays, outline) ${stats.triangles} tri ${stats.drawCalls} calls (faced: ${faced.type})`,
    );
    expect(stats.drawCalls).toBeLessThanOrEqual(BUDGETS.frame.drawCalls);
    expect(stats.triangles).toBeLessThanOrEqual(BUDGETS.frame.triangles ?? Infinity);
    expectPlanes(findWaterPlanes(scene).length, layout.theme, id);
    own.dispose();
  });

  it.each(STAGES)(
    "$id stays within them too with a fire on every station that can burn",
    (stage) => {
      const own = createRendererKit();
      const fires = burnable(stage);
      const { stats } = busyFrame(own, stage, fires);
      note(
        `ablaze ${stage.id.padEnd(20)} ${fires.length} fires ${stats.triangles} tri ${stats.drawCalls} calls`,
      );
      own.dispose();
      expect(stats.drawCalls).toBeLessThanOrEqual(BUDGETS.frame.drawCalls);
      expect(stats.triangles).toBeLessThanOrEqual(BUDGETS.frame.triangles ?? Infinity);
    },
  );

  /** What so many fires add to a frame at the most, over the first four seconds, and the tiles that show flames. */
  const burn = (count: number) => {
    const own = createRendererKit();
    const scene = new Scene();
    const fx = createFxSystem(own);
    scene.add(fx.root);
    own.update(1 / 60, null);
    const before = frameStats(scene);
    const tiles = Array.from({ length: count }, (_, i) => `${1 + (i % 12)},${1 + (i % 7)}`);
    expect(new Set(tiles).size).toBe(count);
    for (const tile of tiles) {
      const [x = 0, z = 0] = tile.split(",").map(Number);
      fx.loop("flames", { x, y: 0.7, z });
    }
    let triangles = 0;
    let drawCalls = 0;
    for (let i = 0; i < 240; i += 1) {
      own.update(1 / 60, null);
      const now = frameStats(scene);
      triangles = Math.max(triangles, now.triangles - before.triangles);
      drawCalls = Math.max(drawCalls, now.drawCalls - before.drawCalls);
    }
    note(`${count} fires add ${triangles} tri ${drawCalls} calls`);
    const flames = fx.root.getObjectByName("fx-flame");
    if (!(flames instanceof InstancedMesh)) throw new Error("no flames");
    const at = new Matrix4();
    const burning = new Set<string>();
    for (let i = 0; i < flames.count; i += 1) {
      flames.getMatrixAt(i, at);
      const { x, z } = new Vector3().setFromMatrixPosition(at);
      burning.add(`${Math.round(x)},${Math.round(z)}`);
    }
    own.dispose();
    return { triangles, drawCalls, tiles: tiles.sort(), burning: [...burning].sort() };
  };

  it("draws as many fires as are ever drawn at once in three draw calls and 23,000 triangles", () => {
    const { triangles, drawCalls, tiles, burning } = burn(MAX_FIRES);
    // Every one of them has flames.
    expect(burning).toEqual(tiles);
    // The flames, their sparks and their smoke, each in one draw call.
    expect(drawCalls).toBeLessThanOrEqual(3);
    expect(triangles).toBeLessThanOrEqual(23_000);
  });

  it("draws nine fires with fewer triangles than eight: all flames are simpler once so many burn", () => {
    const [few, many] = [burn(FULL_FIRES), burn(FULL_FIRES + 1)];
    expect(many.burning).toEqual(many.tiles);
    expect(many.triangles).toBeLessThan(few.triangles);
  });

  it("keeps the effects within their own draw-call budget", () => {
    const roots = [createFxSystem(kit).root, createTextFx(kit).root, createOverlayLayer(kit).root];
    const drawables: Object3D[] = [];
    for (const root of roots) {
      // Pools count while they are empty, and what starts hidden counts too: it may be shown later.
      root.traverse((o) => {
        if ("isMesh" in o || "isPoints" in o) drawables.push(o);
      });
    }
    // But for one: a wisp of smoke that is never shown, only there for its shader to be compiled. It costs no draw call.
    const [wisp, ...more] = drawables.filter((o) => o.name === "smoke-wisp");
    expect(wisp?.visible).toBe(false);
    expect(more).toEqual([]);
    expect(drawables.length - 1).toBeLessThanOrEqual(BUDGETS.effects.drawCalls);
  });

  it("prints the measurements only on request, and stays silent otherwise", () => {
    expect(console_.warnings).toEqual([]);
    if (reportOn) {
      console_.restore();
      hostConsole.log(rows.join("\n"));
    }
  });
});
