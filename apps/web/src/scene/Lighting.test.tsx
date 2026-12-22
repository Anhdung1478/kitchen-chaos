import { createRendererKit, type LevelTheme, type RendererKit } from "@kc/game-renderer";
import { render } from "@testing-library/react";
import { Box3, Color, Fog, Scene, Vector3 } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KitContext } from "./kit";
import { Lighting } from "./Lighting";

const fiber = vi.hoisted(() => ({ state: null as unknown }));
vi.mock("@react-three/fiber", () => ({
  useThree: (select: (s: unknown) => unknown) => select(fiber.state),
}));

const boxA = new Box3(new Vector3(0, 0, 0), new Vector3(10, 3, 8));
const boxB = new Box3(new Vector3(0, 0, 0), new Vector3(14, 3, 8));

let kit: RendererKit;
let scene: Scene;
const tree = (theme: LevelTheme, bounds: Box3 | null) => (
  <KitContext.Provider value={kit}>
    <Lighting theme={theme} bounds={bounds} />
  </KitContext.Provider>
);

describe("Lighting", () => {
  beforeEach(() => {
    kit = createRendererKit();
    scene = new Scene();
    fiber.state = { scene };
  });
  afterEach(() => kit.dispose());

  it("puts the rig, background and fog in place before any bounds, and restores them on unmount", () => {
    const before = new Color("#123456");
    const fog = new Fog(0x111111, 1, 2);
    scene.background = before;
    scene.fog = fog;
    const { unmount } = render(tree("night-market", null));
    expect(scene.children).toHaveLength(1);
    expect(scene.background).not.toBe(before);
    expect(scene.fog).not.toBe(fog);
    expect(scene.fog).not.toBeNull();
    unmount();
    expect(scene.children).toEqual([]);
    expect(scene.background).toBe(before);
    expect(scene.fog).toBe(fog);
  });

  it("fits the shadow camera when bounds arrive and when they change, with the same rig", () => {
    const { rerender } = render(tree("starter-kitchen", null));
    const root = scene.children[0];
    const key = root?.children.find((c) => c.type === "DirectionalLight") as
      import("three").DirectionalLight | undefined;
    expect(key).toBeDefined();
    const before = key?.shadow.camera.right;
    rerender(tree("starter-kitchen", boxA));
    const first = key?.shadow.camera.right;
    expect(first).not.toBe(before);
    rerender(tree("starter-kitchen", boxB));
    expect(key?.shadow.camera.right).not.toBe(first);
    expect(scene.children).toEqual([root]);
  });

  it("makes a new rig for a new theme and disposes the old one", () => {
    const { rerender } = render(tree("starter-kitchen", boxA));
    const first = scene.children[0];
    rerender(tree("night-market", boxA));
    expect(scene.children).toHaveLength(1);
    expect(scene.children[0]).not.toBe(first);
  });
});
