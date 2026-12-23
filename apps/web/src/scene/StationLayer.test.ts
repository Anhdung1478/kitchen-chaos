import type { FxLoopHandle, FxSystem, LevelView } from "@kc/game-renderer";
import { Group, type Object3D } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeItemSnap, makeStationSnap } from "../game/testing/snapshots";
import { viewWith } from "../game/view/testing";
import { StationLayer } from "./StationLayer";

const spies = vi.hoisted(() => ({
  stacks: [] as { object: unknown; counts: { plates: number; bowls: number } }[],
  heat: [] as { object: unknown; active: boolean }[],
}));
vi.mock("@kc/game-renderer", async (importOriginal) => {
  const real = await importOriginal<typeof import("@kc/game-renderer")>();
  return {
    ...real,
    setStackCounts: (object: Object3D, counts: { plates: number; bowls: number }) => {
      spies.stacks.push({ object, counts: { plates: counts.plates, bowls: counts.bowls } });
      real.setStackCounts(object, counts);
    },
    setHeatActive: (object: Object3D, active: boolean) => {
      spies.heat.push({ object, active });
      real.setHeatActive(object, active);
    },
  };
});

const TYPES = [
  "plate-stack",
  "stove",
  "grill",
  "sink",
  "counter",
  "dirty-return",
  "bowl-stack",
  "board",
];

function fakeLevel() {
  const handles = new Map<number, Group>();
  const proxies = new Map<number, Group>();
  for (let id = 1; id <= TYPES.length; id++) {
    handles.set(id, new Group());
    proxies.set(id, new Group());
  }
  const level = {
    station: (id: number) => {
      const h = handles.get(id);
      if (h === undefined) throw new Error(`no station ${id}`);
      return h;
    },
    stationProxy: (id: number) => proxies.get(id) ?? new Group(),
  } as Partial<LevelView> as LevelView;
  return { level, handles, proxies };
}

function fakeFx() {
  const handles: (FxLoopHandle & { stop: ReturnType<typeof vi.fn> })[] = [];
  const loop = vi.fn((kind: FxLoopHandle["kind"]) => {
    const h = {
      kind,
      active: true,
      setPosition: vi.fn(),
      setDirection: vi.fn(),
      setIntensity: vi.fn(),
      stop: vi.fn(),
    };
    handles.push(h);
    return h;
  });
  return { fx: { loop } as Partial<FxSystem> as FxSystem, loop, handles };
}

const pan = (progress: number) => [
  makeItemSnap(1, { t: "station", id: 2 }, { def: "pan" }),
  makeItemSnap(2, { t: "in", item: 1, index: 0 }, { def: "egg", progress }),
];

describe("StationLayer", () => {
  afterEach(() => {
    spies.stacks.length = 0;
    spies.heat.length = 0;
  });

  it("shows a plate stack's count, and only when it changes", () => {
    const { level, handles } = fakeLevel();
    const layer = new StationLayer(level, fakeFx().fx, vi.fn());
    layer.sync(viewWith(TYPES, [], [makeStationSnap(1, { plates: 3 })]));
    const onStack = () => spies.stacks.filter((s) => s.object === handles.get(1));
    expect(onStack().map((s) => s.counts)).toEqual([{ plates: 3, bowls: 0 }]);
    layer.sync(viewWith(TYPES, [], [makeStationSnap(1, { plates: 3 })]));
    expect(onStack()).toHaveLength(1);
    layer.sync(viewWith(TYPES, [], [makeStationSnap(1, { plates: 1 })]));
    expect(onStack().map((s) => s.counts.plates)).toEqual([3, 1]);
  });

  it("shows the counts of the bowl stack, the sink and the dirty return", () => {
    const { level, handles } = fakeLevel();
    const layer = new StationLayer(level, fakeFx().fx, vi.fn());
    layer.sync(
      viewWith(
        TYPES,
        [],
        [
          makeStationSnap(4, { plates: 2, bowls: 1 }),
          makeStationSnap(6, { plates: 1 }),
          makeStationSnap(7, { bowls: 5 }),
        ],
      ),
    );
    const last = (id: number) =>
      spies.stacks.filter((s) => s.object === handles.get(id)).at(-1)?.counts;
    expect(last(4)).toEqual({ plates: 2, bowls: 1 });
    expect(last(6)).toEqual({ plates: 1, bowls: 0 });
    expect(last(7)).toEqual({ plates: 0, bowls: 5 });
    expect(last(5)).toBeUndefined();
  });

  it("lights a stove while its cookware cooks and a grill while it holds an item", () => {
    const { level, handles } = fakeLevel();
    const layer = new StationLayer(level, fakeFx().fx, vi.fn());
    const heatOf = (id: number) =>
      spies.heat.filter((h) => h.object === handles.get(id)).map((h) => h.active);
    layer.sync(viewWith(TYPES, pan(0)));
    expect(heatOf(2)).toEqual([false]);
    layer.sync(viewWith(TYPES, pan(30)));
    layer.sync(viewWith(TYPES, pan(40)));
    expect(heatOf(2)).toEqual([false, true]);
    layer.sync(viewWith(TYPES, [makeItemSnap(5, { t: "station", id: 3 }, { def: "pork" })]));
    expect(heatOf(2)).toEqual([false, true, false]);
    expect(heatOf(3).at(-1)).toBe(true);
  });

  it("starts a frying pan's sound and spatter once, and stops both on dispose", () => {
    const { level, handles } = fakeLevel();
    const { fx, loop, handles: loops } = fakeFx();
    const sound = vi.fn();
    const layer = new StationLayer(level, fx, sound);
    layer.sync(viewWith(TYPES, pan(30)));
    layer.sync(viewWith(TYPES, pan(50)));
    expect(sound.mock.calls).toEqual([["cook:2", "fry"]]);
    expect(loop).toHaveBeenCalledTimes(1);
    expect(loop).toHaveBeenCalledWith("frySpatter", handles.get(2));
    layer.dispose();
    expect(sound.mock.calls).toEqual([
      ["cook:2", "fry"],
      ["cook:2", null],
    ]);
    expect(loops[0]?.stop).toHaveBeenCalledTimes(1);
  });

  it("stops a loop when the cooking ends, and runs a silent smoke loop and a fire loop", () => {
    const { level, handles } = fakeLevel();
    const { fx, loop, handles: loops } = fakeFx();
    const sound = vi.fn();
    const layer = new StationLayer(level, fx, sound);
    layer.sync(viewWith(TYPES, pan(30)));
    layer.sync(viewWith(TYPES, pan(0)));
    expect(sound.mock.calls).toEqual([
      ["cook:2", "fry"],
      ["cook:2", null],
    ]);
    expect(loops[0]?.stop).toHaveBeenCalledTimes(1);
    layer.sync(
      viewWith(
        TYPES,
        [makeItemSnap(5, { t: "station", id: 3 }, { def: "pork", state: "burnt" })],
        [makeStationSnap(5, { onFire: true })],
      ),
    );
    expect(loop).toHaveBeenCalledWith("smoke", handles.get(3));
    expect(loop).toHaveBeenCalledWith("flames", handles.get(5));
    expect(sound).toHaveBeenLastCalledWith("fire:5", "fire");
    expect(sound.mock.calls.some(([key]) => key === "smoke:3")).toBe(false);
  });

  function lidOn(parent: Object3D | undefined): Group {
    const lid = new Group();
    lid.name = "lid";
    parent?.add(lid);
    return lid;
  }

  it("animates the trash lid open on triggerTrash and closes it after 0.45 s", () => {
    const { level, handles } = fakeLevel();
    const lid = lidOn(handles.get(5));
    const layer = new StationLayer(level, fakeFx().fx, vi.fn());
    layer.triggerTrash(5);
    layer.update(0.1);
    expect(lid.rotation.x).toBeLessThan(-0.5);
    for (let i = 0; i < 6; i++) layer.update(0.08);
    expect(lid.rotation.x).toBe(0);
  });

  it("turns the lid of the outline proxy with the lid in the scene", () => {
    const { level, handles, proxies } = fakeLevel();
    const lid = lidOn(handles.get(5));
    const outlined = lidOn(proxies.get(5));
    const layer = new StationLayer(level, fakeFx().fx, vi.fn());
    layer.triggerTrash(5);
    layer.update(0.1);
    expect(outlined.rotation.x).toBeLessThan(-0.5);
    expect(outlined.rotation.x).toBe(lid.rotation.x);
    for (let i = 0; i < 6; i++) layer.update(0.08);
    expect(outlined.rotation.x).toBe(0);
  });

  it("keeps the lid still under reduced motion, and shuts it at once when that is turned on", () => {
    const { level, handles } = fakeLevel();
    const lid = lidOn(handles.get(5));
    const kit = { reducedMotion: true };
    const layer = new StationLayer(level, fakeFx().fx, vi.fn(), kit);
    layer.triggerTrash(5);
    layer.update(0.1);
    expect(lid.rotation.x).toBe(0);
    kit.reducedMotion = false;
    layer.update(0.1);
    expect(lid.rotation.x).toBe(0);
    layer.triggerTrash(5);
    layer.update(0.1);
    expect(lid.rotation.x).toBeLessThan(-0.5);
    kit.reducedMotion = true;
    layer.update(0.016);
    expect(lid.rotation.x).toBe(0);
  });

  it("counts its fires and weakens their flames alone, also of one that starts later", () => {
    const { level } = fakeLevel();
    const { fx, handles } = fakeFx();
    const layer = new StationLayer(level, fx, vi.fn());
    const burning = (...ids: number[]) => ids.map((id) => makeStationSnap(id, { onFire: true }));
    expect(layer.fires).toBe(0);
    layer.sync(viewWith(TYPES, [], burning(3)));
    expect(layer.fires).toBe(1);
    layer.setFlames(0.5);
    const [first] = handles.filter((h) => h.kind === "flames");
    expect(first?.setIntensity).toHaveBeenLastCalledWith(0.5);
    layer.sync(viewWith(TYPES, pan(20), burning(3, 5)));
    expect(layer.fires).toBe(2);
    const flames = handles.filter((h) => h.kind === "flames");
    expect(flames).toHaveLength(2);
    expect(flames[1]?.setIntensity).toHaveBeenLastCalledWith(0.5);
    layer.setFlames(1);
    for (const h of flames) expect(h.setIntensity).toHaveBeenLastCalledWith(1);
    for (const h of handles) if (h.kind !== "flames") expect(h.setIntensity).not.toHaveBeenCalled();
    layer.sync(viewWith(TYPES, [], burning(5)));
    expect(layer.fires).toBe(1);
  });
});
