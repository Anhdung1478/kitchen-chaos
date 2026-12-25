// How the kitchen scene is wired to the runtime: effects from events, the gangplank, when the
// station layer runs, StrictMode and a new runtime (rejoin).
import { render } from "@testing-library/react";
import {
  buildLevel,
  createRendererKit,
  getStackCounts,
  stackPoint,
  type LevelView,
  type RendererKit,
} from "@kc/game-renderer";
import { StrictMode } from "react";
import { Box3, OrthographicCamera, Scene, Vector3, type Mesh } from "three";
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
import { HOP_SECONDS, StationLayer } from "./StationLayer";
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
    level = buildLevel(kit, levelLayoutFrom(rt.runtime.level));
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
    level = buildLevel(kit, levelLayoutFrom(rt.runtime.level));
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
    level = buildLevel(kit, levelLayoutFrom(rt.runtime.level));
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
    level = buildLevel(kit, levelLayoutFrom(rt.runtime.level));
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

  describe("a washed dish", () => {
    /** The kitchen after a dish was washed into the rack beside the sink. */
    function washed(over: { plates?: number; bowls?: number }, before = {}) {
      const rt = newRuntime();
      const sink = stationOf(rt.runtime, "sink");
      const rack = stationOf(rt.runtime, "dish-rack");
      const k = mountOn(rt);
      snapshot(rt.runtime, {
        stations: [makeStationSnap(sink, { plates: 2 }), makeStationSnap(rack, before)],
      });
      const start = stackPoint(level.station(sink), "plate")!;
      snapshot(rt.runtime, {
        stations: [makeStationSnap(sink, { plates: 1 }), makeStationSnap(rack, over)],
      });
      const model = level.station(rack);
      const pile = model.getObjectByName("stack") as Mesh;
      /** The middle of the dish on its way: that of the last corners of the pile, a whole plate. */
      const corners = 3 * 336;
      const dish = () => {
        const p = pile.geometry.getAttribute("position");
        const box = new Box3();
        for (let i = p.count - corners; i < p.count; i += 1) {
          box.expandByPoint(new Vector3().fromBufferAttribute(p, i).applyMatrix4(pile.matrixWorld));
        }
        return box.getCenter(new Vector3());
      };
      return { rt, k, sink, rack, model, pile, start, dish };
    }

    it("jumps from the basin onto the rack's pile of its kind, and counts there once it has landed", () => {
      const { k, model, pile, start, dish } = washed({ plates: 1, bowls: 2 }, { bowls: 2 });
      const end = stackPoint(model, "plate")!;
      expect(getStackCounts(model)).toEqual({ plates: 0, bowls: 2 });
      expect(pile.visible).toBe(true);
      expect(Math.hypot(dish().x - start.x, dish().z - start.z)).toBeLessThan(0.05);
      let highest = 0;
      let before = Infinity;
      for (let t = 0; t < HOP_SECONDS - 0.02; t += 1 / 60) {
        k.frame(null, 1 / 60);
        const at = dish();
        highest = Math.max(highest, at.y);
        const left = Math.hypot(at.x - end.x, at.z - end.z);
        expect(left).toBeLessThan(before);
        before = left;
      }
      expect(highest).toBeGreaterThan(end.y + 0.3);
      expect(before).toBeLessThan(0.1);
      k.frame(null, 0.05);
      expect(getStackCounts(model)).toEqual({ plates: 1, bowls: 2 });
    });

    it("is simply there under reduced motion, and in a match joined or synchronised again", () => {
      kit.setReducedMotion(true);
      const still = washed({ plates: 1 });
      expect(getStackCounts(still.model)).toEqual({ plates: 1, bowls: 0 });
      kit.setReducedMotion(false);
      snapshot(still.rt.runtime, {
        stations: [makeStationSnap(still.rack, { plates: 3, bowls: 1 })],
      });
      expect(getStackCounts(still.model)).toEqual({ plates: 3, bowls: 1 });
    });

    it("lands at once when the next one comes or a chef takes one from the rack", () => {
      const { rt, k, sink, rack, model } = washed({ plates: 1 });
      snapshot(rt.runtime, {
        stations: [makeStationSnap(sink, { plates: 0 }), makeStationSnap(rack, { plates: 2 })],
      });
      expect(getStackCounts(model)).toEqual({ plates: 1, bowls: 0 });
      snapshot(rt.runtime, { stations: [makeStationSnap(rack, { plates: 1 })] });
      expect(getStackCounts(model)).toEqual({ plates: 1, bowls: 0 });
      k.frame(null, 1);
      expect(getStackCounts(model)).toEqual({ plates: 1, bowls: 0 });
    });

    it("stays where a chef puts a clean one back on the rack: no dish left the sink", () => {
      const { rt, k, rack, model } = washed({ plates: 1 });
      k.frame(null, HOP_SECONDS);
      snapshot(rt.runtime, { stations: [makeStationSnap(rack, { plates: 2 })] });
      expect(getStackCounts(model)).toEqual({ plates: 2, bowls: 0 });
    });

    it("leaves nothing in the air when the kitchen goes", () => {
      const { k, model } = washed({ plates: 1 });
      k.dispose();
      kitchen = null;
      expect(getStackCounts(model)).toEqual({ plates: 1, bowls: 0 });
    });
  });

  it("stands the last plate of a stack, with food in it, where it stood as a clean one", () => {
    const rt = newRuntime();
    const stack = stationOf(rt.runtime, "plate-stack");
    const k = mountOn(rt);
    snapshot(rt.runtime, { stations: [makeStationSnap(stack, { plates: 1 })] });
    const model = level.station(stack);
    scene.updateMatrixWorld(true);
    const box = new Box3().setFromObject(model.getObjectByName("stack")!);
    const inside = (index: number) => ({ t: "in", item: 40, index }) as const;
    snapshot(rt.runtime, {
      stations: [makeStationSnap(stack)],
      items: [
        makeItemSnap(40, { t: "station", id: stack }, { def: "plate" }),
        makeItemSnap(41, inside(0), { def: "bread", state: "cooked", method: "grill" }),
        makeItemSnap(42, inside(1), { def: "pork", state: "cooked", method: "grill" }),
      ],
    });
    expect(getStackCounts(model)).toEqual({ plates: 0, bowls: 0 });
    const dish = k.items.objectFor(40)!;
    expect(dish.visible).toBe(true);
    scene.updateMatrixWorld(true);
    const at = new Box3().setFromObject(dish);
    expect(at.min.y).toBeCloseTo(box.min.y, 2);
    for (const axis of ["x", "z"] as const) {
      expect((at.min[axis] + at.max[axis]) / 2).toBeCloseTo((box.min[axis] + box.max[axis]) / 2, 1);
    }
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
