import { render } from "@testing-library/react";
import { createRendererKit, type RendererKit } from "@kc/game-renderer";
import { OrthographicCamera, Scene, type Object3D } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeDelta, makeItemSnap, makePlayerSnap } from "../game/testing/snapshots";
import { publishFrame, clearFrame } from "./frameBus";
import { KitContext } from "./kit";
import { KitchenScene } from "./KitchenScene";
import { makeTestRuntime, type TestRuntime } from "./testing/testRuntime";

type FrameCallback = (state: unknown, dt: number) => void;

const fiber = vi.hoisted(() => ({
  frames: [] as { cb: unknown; priority: number | undefined }[],
  state: null as unknown,
}));

vi.mock("@react-three/fiber", () => ({
  useFrame: (cb: unknown, priority?: number) => {
    fiber.frames.push({ cb, priority });
  },
  useThree: (select: (s: unknown) => unknown) => select(fiber.state),
}));

let rt: TestRuntime;
let kit: RendererKit;
let scene: Scene;
let camera: OrthographicCamera;

function mount() {
  return render(
    <KitContext.Provider value={kit}>
      <KitchenScene runtime={rt.runtime} />
    </KitContext.Provider>,
  );
}
const runFrame = (dt = 0.016) => {
  const latest = fiber.frames.at(-1);
  (latest?.cb as FrameCallback)({}, dt);
};
const names = (root: Object3D): string[] => root.children.map((c) => c.name);

describe("KitchenScene", () => {
  beforeEach(() => {
    rt = makeTestRuntime();
    kit = createRendererKit();
    scene = new Scene();
    camera = new OrthographicCamera();
    fiber.state = { scene, camera, size: { width: 1280, height: 720 } };
  });
  afterEach(() => {
    fiber.frames.length = 0;
    clearFrame();
    rt.dispose();
    kit.dispose();
  });

  it("adds the level, the chefs and the effects, frames the camera on the level, and removes all of it on unmount", () => {
    const subscribe = vi.spyOn(rt.runtime, "subscribe");
    const { unmount } = mount();
    expect(names(scene)).toEqual(expect.arrayContaining(["level:starter-kitchen", "kitchen"]));
    const kitchen = scene.getObjectByName("kitchen");
    expect(kitchen?.getObjectByName("chef:0")).toBeDefined();
    expect(kitchen?.getObjectByName("chef:1")).toBeDefined();
    expect(scene.children.length).toBe(3); // level, kitchen, effects
    expect((camera as { manual?: boolean }).manual).toBe(true);
    expect(camera.top).not.toBe(1);
    expect(subscribe).toHaveBeenCalledTimes(1);

    unmount();
    expect(scene.children).toEqual([]);
  });

  it("draws an item from an applied snapshot in the chef's hands and poses the chefs from the frame bus", () => {
    mount();
    rt.runtime.onSnapshot(
      makeDelta(1, {
        players: [makePlayerSnap(0), makePlayerSnap(1)],
        items: [makeItemSnap(7, { t: "held", slot: 0 }, { def: "onion" })],
      }),
    );
    const item = scene.getObjectByName("item-7");
    expect(item?.parent?.name).toBe("bone:carry");
    publishFrame(rt.runtime.frame(rt.now.t));
    runFrame();
    const chef = scene.getObjectByName("chef:0");
    expect(chef?.visible).toBe(true);
    expect(chef?.position.x).toBeCloseTo(1.5);
  });

  it("disposes the effects and unsubscribes on unmount", () => {
    const { unmount } = mount();
    const listeners = (rt.runtime as unknown as { listeners: Set<unknown> }).listeners;
    expect(listeners.size).toBe(1);
    unmount();
    expect(listeners.size).toBe(0);
    rt.runtime.onSnapshot(
      makeDelta(1, { items: [makeItemSnap(7, { t: "held", slot: 0 }, { def: "onion" })] }),
    );
    expect(scene.getObjectByName("item-7")).toBeUndefined();
  });
});
