// The target highlight and the world labels against the real kitchen scene: the LevelView and item
// layer lookup the kitchen registers, over the blockout lookup the target driver registers.
import { act, render, screen } from "@testing-library/react";
import {
  createRendererKit,
  getModelMeta,
  type RendererKit,
  type TargetHighlight,
} from "@kc/game-renderer";
import { Group, OrthographicCamera, Scene, Vector3, type Object3D } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useRuntimeHolder } from "../game/matchController";
import { PROMPT_CLEARANCE, PROMPT_LIFT, WorldLabels } from "../screens/hud/WorldLabels";
import { useTargetStore } from "../state/target";
import { clearFrame } from "./frameBus";
import { KitContext } from "./kit";
import { KitchenScene } from "./KitchenScene";
import { sceneLookup } from "./sceneLookup";
import { TargetDriver } from "./targetDriver";
import { FACING_UP, runtimeAt, stationIdAt, type RuntimeAtOptions } from "./testing/runtimeAt";

const fiber = vi.hoisted(() => ({ state: null as unknown }));
vi.mock("@react-three/fiber", () => ({
  useFrame: () => undefined,
  useThree: (select: (s: unknown) => unknown) => select(fiber.state),
}));

type SpyHighlight = TargetHighlight & { setTarget: ReturnType<typeof vi.fn> };
const spies = vi.hoisted(() => ({
  highlights: [] as unknown[],
  stackCounts: [] as { object: unknown; counts: unknown; order: number }[],
  targets: [] as { object: unknown; order: number }[],
  order: 0,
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
        setTarget: vi.fn((t: Object3D | null) => {
          spies.order += 1;
          spies.targets.push({ object: t, order: spies.order });
          made.setTarget(t);
        }),
      };
      spies.highlights.push(wrapped);
      return wrapped;
    },
    setStackCounts: (object: Object3D, counts: { plates: number; bowls: number }) => {
      spies.order += 1;
      spies.stackCounts.push({ object, counts, order: spies.order });
      real.setStackCounts(object, counts);
    },
  };
});

const SIZE = { width: 1280, height: 720 };
const DOWN = 64;
let kit: RendererKit;
let scene: Scene;
let camera: OrthographicCamera;
let disposers: (() => void)[] = [];

beforeEach(() => {
  kit = createRendererKit();
  scene = new Scene();
  camera = new OrthographicCamera();
  fiber.state = { scene, camera, size: SIZE };
});
afterEach(() => {
  for (const d of disposers.reverse()) d();
  disposers = [];
  spies.highlights.length = 0;
  spies.stackCounts.length = 0;
  spies.targets.length = 0;
  act(() => useRuntimeHolder.setState({ runtime: null }));
  clearFrame();
  kit.dispose();
});

/** A target driver (blockout lookup, priority 0) and the kitchen scene (its lookup, priority 1). */
function setUp(opts: RuntimeAtOptions) {
  const made = runtimeAt(opts);
  const driver = new TargetDriver(kit, made.runtime, new Group());
  const highlight = spies.highlights.at(-1) as SpyHighlight;
  const kitchen = render(
    <KitContext.Provider value={kit}>
      <KitchenScene runtime={made.runtime} />
    </KitContext.Provider>,
  );
  let kitchenMounted = true;
  const unmountKitchen = () => {
    if (kitchenMounted) kitchen.unmount();
    kitchenMounted = false;
  };
  let live = true;
  const stop = () => {
    if (!live) return;
    live = false;
    unmountKitchen();
    driver.dispose();
    made.dispose();
  };
  disposers.push(stop);
  return { runtime: made.runtime, driver, highlight, unmountKitchen, stop };
}

const isLevelViewProxy = (o: unknown): boolean =>
  o !== null &&
  getModelMeta(o as Object3D)?.family === "station" &&
  !(o as Object3D).name.startsWith("station-proxy:");

const inScene = (o: Object3D): boolean => {
  let p: Object3D | null = o;
  while (p !== null && p !== scene) p = p.parent;
  return p === scene;
};

describe("target highlight on the kitchen scene", () => {
  it("outlines the level view's proxy of the station aimed at", () => {
    const { runtime, driver, highlight } = setUp({ x: 3.5, y: 2.5, facing: FACING_UP });
    const crate = stationIdAt(runtime, 3, 1);
    driver.frame(camera, SIZE);
    const outlined = highlight.setTarget.mock.calls.at(-1)?.[0] as Object3D;
    expect(isLevelViewProxy(outlined)).toBe(true);
    expect(outlined).toBe(sceneLookup()?.stationProxy(crate));
  });

  it("outlines a floor item's object from the item layer", () => {
    const { driver, highlight } = setUp({
      x: 6.5,
      y: 2.5,
      facing: DOWN,
      items: [{ id: 40, def: "egg", loc: { t: "floor", x: 650, y: 350 } }],
    });
    driver.frame(camera, SIZE);
    expect(useTargetStore.getState().prompt?.target).toEqual({ kind: "floorItem", itemId: 40 });
    const outlined = highlight.setTarget.mock.calls.at(-1)?.[0] as Object3D | null;
    expect(outlined).not.toBeNull();
    expect(outlined).toBe(sceneLookup()?.itemObject(40));
    expect(inScene(outlined as Object3D)).toBe(true);
  });

  it("sets a stack's live count on its level view proxy before outlining it", () => {
    const made = runtimeAt({ x: 2.5, y: 7.5, facing: DOWN });
    const stack = stationIdAt(made.runtime, 2, 8);
    made.dispose();
    const { driver, highlight } = setUp({
      x: 2.5,
      y: 7.5,
      facing: DOWN,
      stations: [{ id: stack, plates: 3 }],
    });
    driver.frame(camera, SIZE);
    const proxy = sceneLookup()?.stationProxy(stack);
    expect(isLevelViewProxy(proxy)).toBe(true);
    const onProxy = spies.stackCounts.filter((c) => c.object === proxy);
    expect(onProxy.map((c) => c.counts)).toEqual([{ plates: 3, bowls: 0 }]);
    expect(highlight.setTarget.mock.calls.at(-1)?.[0]).toBe(proxy);
    const outlined = spies.targets.find((t) => t.object === proxy);
    // setStackCounts ran before setTarget (the spies share one counter).
    expect(onProxy[0]?.order).toBeLessThan(outlined?.order ?? 0);
  });

  it("anchors the prompt over a floor item at the item's position", () => {
    const { runtime, driver } = setUp({
      x: 6.5,
      y: 2.5,
      facing: DOWN,
      items: [{ id: 40, def: "egg", loc: { t: "floor", x: 650, y: 350 } }],
    });
    act(() => useRuntimeHolder.setState({ runtime, generation: 1 }));
    render(<WorldLabels />);
    act(() => driver.frame(camera, SIZE));
    act(() => driver.frame(camera, SIZE));
    const prompt = screen.getByTestId("hud-prompt");
    expect(prompt).toHaveAttribute("data-e", "pickUp");
    const p = new Vector3(6.5, PROMPT_LIFT, 3.5).project(camera);
    const x = Math.round(((p.x + 1) / 2) * SIZE.width);
    const y = Math.round(((1 - p.y) / 2) * SIZE.height);
    const tile =
      Math.abs(p.x - new Vector3(5.5, PROMPT_LIFT, 3.5).project(camera).x) * (SIZE.width / 2);
    // Over the item's own position, moved up or down only by the clearance (and the prompt's height).
    const match = /translate3d\((-?\d+)px, (-?\d+)px/.exec(prompt.style.transform);
    expect(Number(match?.[1])).toBe(x);
    expect(Math.abs(Number(match?.[2]) - y)).toBeLessThanOrEqual(PROMPT_CLEARANCE * tile + 60);
    expect(prompt.style.visibility).toBe("visible");
  });

  it("takes its lookup back on unmount: the blockout lookup is active again, nothing leaks", () => {
    const { runtime, driver, unmountKitchen, stop } = setUp({ x: 3.5, y: 2.5, facing: FACING_UP });
    const crate = stationIdAt(runtime, 3, 1);
    expect(isLevelViewProxy(sceneLookup()?.stationProxy(crate))).toBe(true);
    unmountKitchen();
    expect(sceneLookup()?.stationProxy(crate)?.name).toBe(`station-proxy:${crate}`);
    driver.frame(camera, SIZE);
    stop();
    expect(sceneLookup()).toBeNull();
  });
});
