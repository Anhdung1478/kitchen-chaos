import type { LevelView } from "@kc/game-renderer";
import { render } from "@testing-library/react";
import { OrthographicCamera, Scene, WebGLRenderTarget } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { programCount, reportWarmup, warmupDone } from "../game/graphicsInfo";
import { ShaderWarmup } from "./ShaderWarmup";

const fiber = vi.hoisted(() => ({ state: null as unknown }));
vi.mock("@react-three/fiber", () => ({
  useThree: (select: (s: unknown) => unknown) => select(fiber.state),
}));

const view = {} as LevelView;
const view2 = {} as LevelView;
let resolve: () => void;
let reject: () => void;
let bound: unknown;
let boundDuringCompile: unknown[];
let compileAsync: ReturnType<typeof vi.fn>;
let setRenderTarget: ReturnType<typeof vi.fn>;
let scene: Scene;
let camera: OrthographicCamera;

function install(compile: () => Promise<void>) {
  boundDuringCompile = [];
  bound = null;
  compileAsync = vi.fn(() => {
    boundDuringCompile.push(bound);
    return compile();
  });
  setRenderTarget = vi.fn((t: unknown) => {
    bound = t;
  });
  fiber.state = {
    gl: {
      compileAsync,
      setRenderTarget,
      getRenderTarget: () => bound,
      info: { programs: [{}, {}, {}] },
    },
    scene,
    camera,
  };
}

beforeEach(() => {
  scene = new Scene();
  camera = new OrthographicCamera();
  install(
    () =>
      new Promise<void>((r) => {
        resolve = r;
      }),
  );
});
afterEach(() => reportWarmup(false));

const mount = (props: { levelView?: LevelView | null; shadows?: boolean; post?: boolean } = {}) => (
  <ShaderWarmup
    levelView={props.levelView === undefined ? view : props.levelView}
    shadows={props.shadows ?? true}
    postprocessing={props.post ?? false}
  />
);

describe("ShaderWarmup", () => {
  it("does nothing until the level exists", () => {
    render(mount({ levelView: null }));
    expect(compileAsync).not.toHaveBeenCalled();
  });

  it("precompiles the scene once the level exists, and not again on a re-render", async () => {
    const { rerender } = render(mount());
    expect(compileAsync).toHaveBeenCalledTimes(1);
    expect(compileAsync).toHaveBeenCalledWith(scene, camera);
    expect(warmupDone()).toBe(false);
    rerender(mount());
    expect(compileAsync).toHaveBeenCalledTimes(1);
    resolve();
    await vi.waitFor(() => expect(warmupDone()).toBe(true));
  });

  it("compiles with no render target bound when there is no composer", () => {
    render(mount({ post: false }));
    expect(boundDuringCompile).toEqual([null]);
    expect(setRenderTarget).not.toHaveBeenCalled();
  });

  it("binds a private render target during the compile call while the composer is on, then restores", () => {
    render(mount({ post: true }));
    expect(boundDuringCompile[0]).toBeInstanceOf(WebGLRenderTarget);
    expect(bound).toBeNull();
    expect(setRenderTarget).toHaveBeenLastCalledWith(null);
  });

  it("restores the render target when the compile call throws, and does not throw", () => {
    install(() => {
      throw new Error("boom");
    });
    expect(() => render(mount({ post: true }))).not.toThrow();
    expect(bound).toBeNull();
    expect(warmupDone()).toBe(false);
  });

  it("precompiles again when the shadow pass or the composer is toggled", () => {
    const { rerender } = render(mount());
    rerender(mount({ shadows: false }));
    expect(compileAsync).toHaveBeenCalledTimes(2);
    rerender(mount({ shadows: false, post: true }));
    expect(compileAsync).toHaveBeenCalledTimes(3);
  });

  it("re-warms for a new level and resets the flag first", async () => {
    const { rerender } = render(mount());
    resolve();
    await vi.waitFor(() => expect(warmupDone()).toBe(true));
    rerender(mount({ levelView: view2 }));
    expect(warmupDone()).toBe(false);
    expect(compileAsync).toHaveBeenCalledTimes(2);
  });

  it("ignores a compile that finishes after the canvas unmounted", async () => {
    const { unmount } = render(mount());
    unmount();
    resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(warmupDone()).toBe(false);
  });

  it("stays not warmed when the compile rejects", async () => {
    install(
      () =>
        new Promise<void>((_, r) => {
          reject = () => r();
        }),
    );
    render(mount());
    reject();
    await Promise.resolve();
    await Promise.resolve();
    expect(warmupDone()).toBe(false);
  });

  it("lets the debug hook count the renderer's programs while mounted", () => {
    const { unmount } = render(mount());
    expect(programCount()).toBe(3);
    unmount();
    expect(programCount()).toBe(0);
  });
});
