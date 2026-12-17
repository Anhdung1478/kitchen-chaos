// How the kitchen scene is wired to the runtime: effects from events, the gangplank, when the
// station layer runs, StrictMode and a new runtime (rejoin).
import { render } from "@testing-library/react";
import { buildLevel, createRendererKit, type LevelView, type RendererKit } from "@kc/game-renderer";
import { StrictMode } from "react";
import { OrthographicCamera, Scene } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MatchRuntime } from "../game/runtime";
import {
  makeDelta,
  makeItemSnap,
  makePlayerSnap,
  makeStationSnap,
} from "../game/testing/snapshots";
import type { GameEvent, ItemSnap, Snapshot } from "../net/protocol";
import { effectsForEvents } from "./effectsForEvents";
import { clearFrame, publishFrame } from "./frameBus";
import { KitContext } from "./kit";
import { KitchenScene, mountKitchen, type Kitchen } from "./KitchenScene";
import { levelLayoutFrom } from "./levelLayout";
import { StationLayer } from "./StationLayer";
import { makeTestRuntime, type TestRuntime } from "./testing/testRuntime";

type FrameCallback = (state: unknown, dt: number) => void;

const fiber = vi.hoisted(() => ({
  frames: [] as unknown[],
  state: null as unknown,
}));
vi.mock("@react-three/fiber", () => ({
  useFrame: (cb: unknown) => {
    fiber.frames.push(cb);
  },
  useThree: (select: (s: unknown) => unknown) => select(fiber.state),
}));

const audio = vi.hoisted(() => ({ loops: [] as [string, string | null][] }));
vi.mock("../game/audioBridge", async (importOriginal) => {
  const real = await importOriginal<typeof import("../game/audioBridge")>();
  return {
    ...real,
    setLoop: (key: string, name: string | null) => {
      audio.loops.push([key, name]);
    },
  };
});

const runtimes: TestRuntime[] = [];
let kit: RendererKit;
let scene: Scene;
let tick: number;

function newRuntime(levelId?: string): TestRuntime {
  const rt = makeTestRuntime(levelId === undefined ? {} : { levelId });
  runtimes.push(rt);
  return rt;
}
function listeners(runtime: MatchRuntime): number {
  return (runtime as unknown as { listeners: Set<unknown> }).listeners.size;
}
function snapshot(runtime: MatchRuntime, over: Partial<Snapshot>): void {
  tick += 3;
  runtime.onSnapshot(makeDelta(tick, { players: [makePlayerSnap(0), makePlayerSnap(1)], ...over }));
}
function stationOf(runtime: MatchRuntime, type: string): number {
  const s = runtime.level.stations.find((st) => st.type === type);
  if (s === undefined) throw new Error(type);
  return s.id;
}

describe("mountKitchen wiring", () => {
  let level: LevelView;
  let kitchen: Kitchen | null;

  beforeEach(() => {
    kit = createRendererKit();
    scene = new Scene();
    tick = 0;
    kitchen = null;
  });
  afterEach(() => {
    kitchen?.dispose();
    level.dispose();
    for (const rt of runtimes.splice(0)) rt.dispose();
    kit.dispose();
    clearFrame();
    audio.loops.length = 0;
    vi.restoreAllMocks();
  });

  function mountOn(rt: TestRuntime): Kitchen {
    level = buildLevel(kit, levelLayoutFrom(rt.runtime.level, rt.runtime.start.levelId));
    scene.add(level.root);
    kitchen = mountKitchen(kit, scene, rt.runtime, level);
    return kitchen;
  }

  it("bursts exactly the effectsForEvents calls for an event batch, once", () => {
    const rt = newRuntime();
    const k = mountOn(rt);
    const board = stationOf(rt.runtime, "board");
    const stove = stationOf(rt.runtime, "stove");
    snapshot(rt.runtime, {
      items: [makeItemSnap(9, { t: "station", id: board }, { def: "pork", state: "chopped" })],
    });
    const burst = vi.spyOn(k.fx, "burst");
    const events: GameEvent[] = [
      { e: "chopDone", itemId: 9 },
      { e: "fireOut", stationId: stove },
      { e: "orderServed", id: 1, slot: 0, base: 20, tip: 0, combo: 1, total: 20 },
      { e: "orderNew", id: 2, recipeId: "banh-mi" },
    ];
    const expected = effectsForEvents(events, rt.runtime.view, (id) => level.itemAnchor(id));
    expect(expected.map((c) => c.burst)).toEqual([
      "chopFlecks",
      "extinguish",
      "confetti",
      "sparkle",
    ]);
    rt.runtime.onEvents(events);
    expect(burst.mock.calls).toEqual(
      expected.map((c) => [c.burst, c.at, c.color === undefined ? undefined : { color: c.color }]),
    );
  });

  it("calls setGangplank when a steady look changes, and on every update during the warning", () => {
    const rt = newRuntime("floating-restaurant");
    level = buildLevel(kit, levelLayoutFrom(rt.runtime.level, "floating-restaurant"));
    const setGangplank = vi.spyOn(level, "setGangplank");
    kitchen = mountKitchen(kit, scene, rt.runtime, level);
    const env = (phase: number, since: number) => [{ id: "gangplank", phase, since }];
    snapshot(rt.runtime, { env: env(0, 2) }); // extended from tick 2: warning from 2 + 600 − 90 = 512
    snapshot(rt.runtime, {});
    tick = 400;
    snapshot(rt.runtime, {});
    tick = 512;
    snapshot(rt.runtime, {}); // 515: warning
    snapshot(rt.runtime, {});
    snapshot(rt.runtime, { env: env(1, 602) });
    snapshot(rt.runtime, {});
    expect(setGangplank.mock.calls).toEqual([
      [1, false],
      [1, true],
      [1, true],
      [0, false],
    ]);
  });

  it("drives the gangplank on every frame of the warning and not at all while it is steady", () => {
    const rt = newRuntime("floating-restaurant");
    level = buildLevel(kit, levelLayoutFrom(rt.runtime.level, "floating-restaurant"));
    const setGangplank = vi.spyOn(level, "setGangplank");
    const k = mountKitchen(kit, scene, rt.runtime, level);
    kitchen = k;
    const env = (phase: number, since: number) => [{ id: "gangplank", phase, since }];
    const frames = (n: number): void => {
      for (let i = 0; i < n; i++) k.frame(rt.runtime.frame(rt.now.t), 0.016);
    };
    snapshot(rt.runtime, { env: env(0, 2) }); // extended, steady until tick 512
    setGangplank.mockClear();
    frames(5);
    expect(setGangplank).not.toHaveBeenCalled();

    tick = 512;
    snapshot(rt.runtime, {}); // 515: the warning
    setGangplank.mockClear();
    frames(4);
    expect(setGangplank.mock.calls).toEqual([
      [1, true],
      [1, true],
      [1, true],
      [1, true],
    ]);

    snapshot(rt.runtime, { env: env(1, 602) }); // retracted: steady again
    setGangplank.mockClear();
    frames(5);
    expect(setGangplank).not.toHaveBeenCalled();
  });

  it("rocks the planks and blinks the lamps from frame to frame during the warning", () => {
    const rt = newRuntime("floating-restaurant");
    level = buildLevel(kit, levelLayoutFrom(rt.runtime.level, "floating-restaurant"));
    const k = mountKitchen(kit, scene, rt.runtime, level);
    kitchen = k;
    snapshot(rt.runtime, { env: [{ id: "gangplank", phase: 0, since: 2 }] });
    tick = 512;
    snapshot(rt.runtime, {});
    const plank = level.root.getObjectByName("plank");
    const lamps = level.root.getObjectByName("warning");
    if (plank === undefined || lamps === undefined) throw new Error("no gangplank parts");
    const angles = new Set<number>();
    const lit = new Set<boolean>();
    // Half a second of frames: the kit's clock advances, the view follows it.
    for (let i = 0; i < 30; i++) {
      kit.update(1 / 60, null);
      k.frame(rt.runtime.frame(rt.now.t), 1 / 60);
      angles.add(plank.rotation.z);
      lit.add(lamps.visible);
    }
    expect(angles.size).toBeGreaterThan(10);
    expect([...lit].sort()).toEqual([false, true]);
  });

  it("runs the station layer after an item or station change only, never per frame", () => {
    const rt = newRuntime();
    const sync = vi.spyOn(StationLayer.prototype, "sync");
    const k = mountOn(rt);
    expect(sync).toHaveBeenCalledTimes(1);
    snapshot(rt.runtime, {});
    snapshot(rt.runtime, { players: [makePlayerSnap(0, { x: 300 }), makePlayerSnap(1)] });
    for (let i = 0; i < 5; i++) k.frame(rt.runtime.frame(rt.now.t), 0.016);
    expect(sync).toHaveBeenCalledTimes(1);
    snapshot(rt.runtime, { items: [makeItemSnap(5, { t: "held", slot: 0 }, { def: "onion" })] });
    expect(sync).toHaveBeenCalledTimes(2);
    const stack = stationOf(rt.runtime, "plate-stack");
    snapshot(rt.runtime, { stations: [makeStationSnap(stack, { plates: 2 })] });
    expect(sync).toHaveBeenCalledTimes(3);
  });
});

describe("KitchenScene lifecycle", () => {
  beforeEach(() => {
    kit = createRendererKit();
    scene = new Scene();
    tick = 0;
    fiber.state = { scene, camera: new OrthographicCamera(), size: { width: 1280, height: 720 } };
  });
  afterEach(() => {
    fiber.frames.length = 0;
    for (const rt of runtimes.splice(0)) rt.dispose();
    kit.dispose();
    clearFrame();
    audio.loops.length = 0;
  });

  const tree = (runtime: MatchRuntime) => (
    <KitContext.Provider value={kit}>
      <KitchenScene runtime={runtime} />
    </KitContext.Provider>
  );

  it("leaves exactly one live kitchen and one subscription after StrictMode's double mount", () => {
    const rt = newRuntime();
    const { unmount } = render(<StrictMode>{tree(rt.runtime)}</StrictMode>);
    expect(listeners(rt.runtime)).toBe(1);
    expect(scene.children.map((c) => c.name).filter((n) => n === "kitchen")).toHaveLength(1);
    expect(scene.children).toHaveLength(3); // level, kitchen, effects
    snapshot(rt.runtime, { items: [makeItemSnap(7, { t: "held", slot: 0 }, { def: "onion" })] });
    const items: unknown[] = [];
    scene.traverse((o) => {
      if (o.name === "item-7") items.push(o);
    });
    expect(items).toHaveLength(1);
    unmount();
    expect(listeners(rt.runtime)).toBe(0);
    expect(scene.children).toEqual([]);
  });

  it("gives a new runtime a fresh kitchen with nothing left from the old one", () => {
    const old = newRuntime();
    const stove = stationOf(old.runtime, "stove");
    const { rerender, unmount } = render(tree(old.runtime));
    const cooking: ItemSnap[] = [
      makeItemSnap(1, { t: "station", id: stove }, { def: "pan" }),
      makeItemSnap(2, { t: "in", item: 1, index: 0 }, { def: "egg", progress: 30 }),
      makeItemSnap(3, { t: "held", slot: 1 }, { def: "onion" }),
    ];
    snapshot(old.runtime, { items: cooking });
    expect(audio.loops).toContainEqual([`cook:${stove}`, "fry"]);
    const oldLevel = scene.children.find((c) => c.name.startsWith("level:"));

    const next = newRuntime();
    rerender(tree(next.runtime));
    expect(listeners(old.runtime)).toBe(0);
    expect(listeners(next.runtime)).toBe(1);
    expect(audio.loops.at(-1)).toEqual([`cook:${stove}`, null]);
    expect(scene.children).toHaveLength(3);
    expect(scene.children).not.toContain(oldLevel);
    for (const id of [1, 2, 3]) expect(scene.getObjectByName(`item-${id}`)).toBeUndefined();
    // The new kitchen works: chefs pose from the new runtime's frames.
    publishFrame(next.runtime.frame(next.now.t));
    (fiber.frames.at(-1) as FrameCallback)({}, 0.016);
    expect(scene.getObjectByName("chef:0")?.visible).toBe(true);
    unmount();
    expect(scene.children).toEqual([]);
  });
});
