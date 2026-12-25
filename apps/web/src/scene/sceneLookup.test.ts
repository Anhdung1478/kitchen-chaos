import {
  createRendererKit,
  setArrivingDish,
  setStackCounts,
  type LevelView,
} from "@kc/game-renderer";
import { Mesh, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
  levelViewLookup,
  registerSceneLookup,
  sceneLookup,
  sceneLookupVersion,
  type SceneLookup,
} from "./sceneLookup";

const make = (): SceneLookup => ({
  stationProxy: () => null,
  itemObject: () => null,
  itemAnchor: () => true,
  ringAnchor: () => true,
  pileTop: () => true,
  pileCount: () => null,
});

describe("scene lookup registry", () => {
  it("uses the highest priority, falls back when it is taken back, and bumps the version on change", () => {
    expect(sceneLookup()).toBeNull();
    const blockout = make();
    const real = make();
    const v0 = sceneLookupVersion();
    const offBlockout = registerSceneLookup(blockout, 0);
    expect(sceneLookup()).toBe(blockout);
    const offReal = registerSceneLookup(real, 1);
    expect(sceneLookup()).toBe(real);
    const v2 = sceneLookupVersion();
    expect(v2).toBe(v0 + 2);
    // A lower priority registered later does not take over.
    const offLate = registerSceneLookup(make(), 0);
    expect(sceneLookup()).toBe(real);
    expect(sceneLookupVersion()).toBe(v2);
    offLate();
    offReal();
    expect(sceneLookup()).toBe(blockout);
    offBlockout();
    offBlockout();
    expect(sceneLookup()).toBeNull();
  });
});

describe("levelViewLookup", () => {
  it("reads proxies and anchors from the level view and objects from the item layer", () => {
    const proxy = new Mesh();
    const item = new Mesh();
    const lookup = levelViewLookup(
      {
        layout: { stations: [{ id: 3 }, { id: 5 }] } as unknown as LevelView["layout"],
        station: () => new Mesh(),
        stationProxy: (id) => (id === 3 ? proxy : new Mesh()),
        itemAnchor: (id, out = new Vector3()) => out.set(id, 0.62, 0),
        ringAnchor: (id, out = new Vector3()) => out.set(id, 1.2, 0),
      },
      (id) => (id === 9 ? item : null),
    );
    expect(lookup.stationProxy(3)).toBe(proxy);
    expect(lookup.itemObject(9)).toBe(item);
    expect(lookup.itemObject(8)).toBeNull();
    const out = new Vector3();
    expect(lookup.itemAnchor(5, out)).toBe(true);
    expect(out.toArray()).toEqual([5, 0.62, 0]);
    expect(lookup.ringAnchor(5, out)).toBe(true);
    expect(out.y).toBe(1.2);
  });

  it("reports a station the level does not have instead of throwing", () => {
    const fail = () => {
      throw new Error("LevelView: no station");
    };
    const lookup = levelViewLookup(
      {
        layout: { stations: [{ id: 3 }] } as unknown as LevelView["layout"],
        station: fail,
        stationProxy: fail,
        itemAnchor: fail,
        ringAnchor: fail,
      },
      () => null,
    );
    const out = new Vector3(1, 2, 3);
    expect(lookup.stationProxy(99)).toBeNull();
    expect(lookup.itemAnchor(99, out)).toBe(false);
    expect(lookup.ringAnchor(99, out)).toBe(false);
    expect(lookup.pileTop(99, "plate", out)).toBe(false);
    expect(out.toArray()).toEqual([1, 2, 3]);
  });

  it("finds the top of each pile as it is drawn, and none where no such dish is seen", () => {
    const kit = createRendererKit();
    const rack = kit.registry.createSync("station:dish-rack");
    const plain = kit.registry.createSync("station:counter");
    const none = () => {
      throw new Error("not asked for");
    };
    const lookup = levelViewLookup(
      {
        layout: { stations: [{ id: 3 }, { id: 4 }] } as unknown as LevelView["layout"],
        station: (id) => (id === 3 ? rack : plain),
        stationProxy: none,
        itemAnchor: none,
        ringAnchor: none,
      },
      () => null,
    );
    const height = (kind: "plate" | "bowl") => {
      const out = new Vector3();
      return lookup.pileTop(3, kind, out) ? out.y : null;
    };
    expect([height("plate"), height("bowl")]).toEqual([null, null]);
    setArrivingDish(rack, { kind: "plate", at: new Vector3(1, 1, 0) });
    expect(height("plate")).toBeNull();
    setStackCounts(rack, { plates: 1, bowls: 0 });
    const one = height("plate") ?? 0;
    expect(one).toBeGreaterThan(0.62);
    expect(height("bowl")).toBeNull();
    setStackCounts(rack, { plates: 4, bowls: 2 });
    expect(height("plate")).toBeGreaterThan(one + 0.2);
    expect(height("bowl")).toBeGreaterThan(one);
    expect(lookup.pileTop(4, "plate", new Vector3())).toBe(false);
    kit.dispose();
  });
});
