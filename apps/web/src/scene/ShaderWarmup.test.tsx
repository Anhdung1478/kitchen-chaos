import type { LevelView } from "@kc/game-renderer";
import { render } from "@testing-library/react";
import { OrthographicCamera, Scene } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reportWarmup, warmupDone } from "../game/graphicsInfo";
import { ShaderWarmup } from "./ShaderWarmup";

const fiber = vi.hoisted(() => ({ state: null as unknown }));
vi.mock("@react-three/fiber", () => ({
  useThree: (select: (s: unknown) => unknown) => select(fiber.state),
}));

const view = {} as LevelView;
let resolve: () => void;
let compileAsync: ReturnType<typeof vi.fn>;
let scene: Scene;
let camera: OrthographicCamera;

beforeEach(() => {
  compileAsync = vi.fn(
    () =>
      new Promise<void>((r) => {
        resolve = r;
      }),
  );
  scene = new Scene();
  camera = new OrthographicCamera();
  fiber.state = { gl: { compileAsync }, scene, camera };
});
afterEach(() => reportWarmup(false));

describe("ShaderWarmup", () => {
  it("does nothing until the level exists", () => {
    render(<ShaderWarmup levelView={null} shadows />);
    expect(compileAsync).not.toHaveBeenCalled();
  });

  it("precompiles the scene once the level exists, and not again on a re-render", async () => {
    const { rerender } = render(<ShaderWarmup levelView={view} shadows />);
    expect(compileAsync).toHaveBeenCalledTimes(1);
    expect(compileAsync).toHaveBeenCalledWith(scene, camera);
    expect(warmupDone()).toBe(false);
    rerender(<ShaderWarmup levelView={view} shadows />);
    expect(compileAsync).toHaveBeenCalledTimes(1);
    resolve();
    await vi.waitFor(() => expect(warmupDone()).toBe(true));
  });

  it("precompiles again when the shadow pass is toggled, which changes the programs", () => {
    const { rerender } = render(<ShaderWarmup levelView={view} shadows />);
    rerender(<ShaderWarmup levelView={view} shadows={false} />);
    expect(compileAsync).toHaveBeenCalledTimes(2);
  });

  it("ignores a compile that finishes after the canvas unmounted", async () => {
    const { unmount } = render(<ShaderWarmup levelView={view} shadows />);
    unmount();
    resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(warmupDone()).toBe(false);
  });
});
