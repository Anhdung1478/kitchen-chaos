import { createRendererKit, type RendererKit, type TargetHighlight } from "@kc/game-renderer";
import { BoxGeometry, Group, Mesh, OrthographicCamera, type Object3D } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTargetStore } from "../state/target";
import { anchors } from "./anchors";
import { registerSceneLookup, sceneLookup, type SceneLookup } from "./sceneLookup";
import { TargetDriver } from "./targetDriver";
import { FACING_UP, runtimeAt, stationIdAt, type RuntimeAtOptions } from "./testing/runtimeAt";

const spies = vi.hoisted(() => ({
  highlights: [] as TargetHighlight[],
  setStackCounts: [] as { object: unknown; counts: unknown }[],
}));

vi.mock("@kc/game-renderer", async (importOriginal) => {
  const real = await importOriginal<typeof import("@kc/game-renderer")>();
  return {
    ...real,
    createTargetHighlight: (kit: RendererKit) => {
      const made = real.createTargetHighlight(kit);
      const wrapped = {
        ...made,
        root: made.root,
        setTarget: vi.fn(made.setTarget),
        setSlot: vi.fn(made.setSlot),
        dispose: vi.fn(made.dispose),
      };
      spies.highlights.push(wrapped);
      return wrapped;
    },
    setStackCounts: (object: Object3D, counts: { plates: number; bowls: number }) => {
      spies.setStackCounts.push({ object, counts });
      real.setStackCounts(object, counts);
    },
  };
});

const SIZE = { width: 1280, height: 720 };
const DOWN = 64;
let kit: RendererKit;
let disposers: (() => void)[] = [];

beforeEach(() => {
  kit = createRendererKit();
});
afterEach(() => {
  for (const d of disposers.reverse()) d();
  disposers = [];
  spies.highlights.length = 0;
  spies.setStackCounts.length = 0;
  kit.dispose();
});

function driverAt(opts: RuntimeAtOptions) {
  const made = runtimeAt(opts);
  const parent = new Group();
  const driver = new TargetDriver(kit, made.runtime, parent);
  let disposed = false;
  const dispose = () => {
    if (!disposed) driver.dispose();
    disposed = true;
  };
  disposers.push(made.dispose, dispose);
  const highlight = spies.highlights.at(-1) as TargetHighlight & {
    setTarget: ReturnType<typeof vi.fn>;
    setSlot: ReturnType<typeof vi.fn>;
    dispose: ReturnType<typeof vi.fn>;
  };
  return { driver, runtime: made.runtime, parent, highlight, dispose };
}

const camera = new OrthographicCamera(-10, 10, 7.5, -7.5, 0.1, 100);

describe("TargetDriver", () => {
  it("creates one highlight under the parent in my slot colour", () => {
    const { parent, highlight } = driverAt({ x: 3.5, y: 2.5, facing: FACING_UP });
    expect(spies.highlights).toHaveLength(1);
    expect(highlight.root.parent).toBe(parent);
    expect(highlight.setSlot).toHaveBeenCalledWith(0);
  });

  it("publishes the prompt and outlines the crate's proxy once, not every frame", () => {
    const { driver, runtime, highlight } = driverAt({ x: 3.5, y: 2.5, facing: FACING_UP });
    const crate = stationIdAt(runtime, 3, 1);
    driver.frame(camera, SIZE);
    driver.frame(camera, SIZE);
    driver.frame(camera, SIZE);
    expect(useTargetStore.getState().prompt?.interact.kind).toBe("takeFromCrate");
    expect(highlight.setTarget).toHaveBeenCalledTimes(1);
    expect(highlight.setTarget).toHaveBeenCalledWith(sceneLookup()?.stationProxy(crate));
  });

  it("projects the anchors last, every frame, with the camera and size it is given", () => {
    const project = vi.spyOn(anchors, "project");
    const { driver } = driverAt({ x: 3.5, y: 2.5, facing: FACING_UP });
    driver.frame(camera, SIZE);
    driver.frame(camera, SIZE);
    expect(project).toHaveBeenCalledTimes(2);
    expect(project).toHaveBeenLastCalledWith(camera, SIZE);
  });

  it("outlines nothing when my chef aims at nothing, and nothing during the countdown", () => {
    const open = driverAt({ x: 6.5, y: 3.5, facing: 0 });
    open.driver.frame(camera, SIZE);
    expect(useTargetStore.getState().prompt?.target).toBeNull();
    expect(open.highlight.setTarget.mock.calls.every((c: unknown[]) => c[0] === null)).toBe(true);
    open.dispose();

    const early = driverAt({ x: 3.5, y: 2.5, facing: FACING_UP, startsAtTick: 400 });
    early.driver.frame(camera, SIZE);
    expect(useTargetStore.getState().prompt).toBeNull();
    expect(early.highlight.setTarget.mock.calls.every((c: unknown[]) => c[0] === null)).toBe(true);
  });

  it("switches to the kitchen scene's lookup when one is registered with a higher priority", () => {
    const { driver, runtime, highlight } = driverAt({ x: 3.5, y: 2.5, facing: FACING_UP });
    const crate = stationIdAt(runtime, 3, 1);
    driver.frame(camera, SIZE);
    const proxy = new Mesh(new BoxGeometry());
    const real: SceneLookup = {
      stationProxy: (id) => (id === crate ? proxy : null),
      itemObject: () => null,
      itemAnchor: () => false,
      ringAnchor: () => false,
      pileTop: () => false,
      pileCount: () => null,
    };
    const unregister = registerSceneLookup(real, 1);
    driver.frame(camera, SIZE);
    expect(highlight.setTarget).toHaveBeenLastCalledWith(proxy);
    unregister();
    driver.frame(camera, SIZE);
    expect(highlight.setTarget).toHaveBeenLastCalledWith(sceneLookup()?.stationProxy(crate));
  });

  it("looks a floor item's object up again until the item layer has built it", () => {
    // From (6.5, 2.5) facing down, the egg on the floor at tile (6, 3) is the target.
    const { driver, highlight } = driverAt({
      x: 6.5,
      y: 2.5,
      facing: DOWN,
      items: [{ id: 40, def: "egg", loc: { t: "floor", x: 650, y: 350 } }],
    });
    const built: { obj: Object3D | null } = { obj: null };
    const unregister = registerSceneLookup(
      {
        stationProxy: () => null,
        itemObject: (id) => (id === 40 ? built.obj : null),
        itemAnchor: () => false,
        ringAnchor: () => false,
        pileTop: () => false,
        pileCount: () => null,
      },
      1,
    );
    driver.frame(camera, SIZE);
    expect(useTargetStore.getState().prompt?.target).toEqual({ kind: "floorItem", itemId: 40 });
    expect(highlight.setTarget).toHaveBeenLastCalledWith(null);
    const calls = highlight.setTarget.mock.calls.length;
    driver.frame(camera, SIZE);
    expect(highlight.setTarget.mock.calls.length).toBe(calls);
    built.obj = new Mesh(new BoxGeometry());
    driver.frame(camera, SIZE);
    expect(highlight.setTarget).toHaveBeenLastCalledWith(built.obj);
    driver.frame(camera, SIZE);
    expect(highlight.setTarget.mock.calls.length).toBe(calls + 1);
    unregister();
  });

  it("publishes who a throw is worth it for, and takes it back when the scene goes", () => {
    // Two tiles from the board at (1, 4), facing it.
    const { driver } = driverAt({
      x: 3.5,
      y: 4.5,
      facing: 128,
      items: [{ id: 40, def: "pork", state: "raw", loc: { t: "held", slot: 0 } }],
    });
    driver.frame(camera, SIZE);
    expect(useTargetStore.getState().throwTaker).not.toBeNull();
    driver.dispose();
    expect(useTargetStore.getState().throwTaker).toBeNull();
  });

  it("gives a plate stack's proxy the live count before outlining it, and again only on change", () => {
    const { driver, runtime } = driverAt({ x: 2.5, y: 7.5, facing: DOWN });
    const stack = stationIdAt(runtime, 2, 8);
    expect(runtime.level.stations[stack - 1]?.type).toBe("plate-stack");
    runtime.onSnapshot({
      tick: 201,
      full: false,
      ack: 0,
      timeLeft: 200,
      score: 0,
      combo: 1,
      players: runtime.start.keyframe.players,
      stations: [{ id: stack, plates: 3 }],
    });
    driver.frame(camera, SIZE);
    driver.frame(camera, SIZE);
    expect(spies.setStackCounts).toEqual([
      { object: sceneLookup()?.stationProxy(stack), counts: { plates: 3, bowls: 0 } },
    ]);
  });

  it("on dispose: disposes the highlight, clears the prompt and takes the blockout lookup back", () => {
    const { driver, highlight, dispose } = driverAt({ x: 3.5, y: 2.5, facing: FACING_UP });
    driver.frame(camera, SIZE);
    expect(sceneLookup()).not.toBeNull();
    dispose();
    expect(highlight.dispose).toHaveBeenCalledTimes(1);
    expect(useTargetStore.getState().prompt).toBeNull();
    expect(sceneLookup()).toBeNull();
  });
});
