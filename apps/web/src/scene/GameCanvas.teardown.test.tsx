// Leaving a match unmounts the whole GameCanvas. R3F unmounts the scene tree in its own root
// through its reconciler, started from an insertion-effect cleanup, while GameCanvas disposes the
// kit in its passive cleanup, so the kit may go first or last. Both orders must be clean.
import { act, render } from "@testing-library/react";
import type { RendererKit } from "@kc/game-renderer";
import { useInsertionEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { OrthographicCamera, Scene } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ItemLayer } from "./ItemLayer";
import { GameCanvas, leaveStill } from "./GameCanvas";
import { makeTestRuntime, type TestRuntime } from "./testing/testRuntime";

const fiber = vi.hoisted(() => ({
  state: null as unknown,
  inner: null as { unmount(): void } | null,
  order: [] as string[],
}));

vi.mock("@react-three/fiber", () => ({
  // Like R3F: the children live in their own root, which is unmounted later, not in this commit.
  Canvas: ({ children }: { children?: ReactNode }) => {
    const host = useMemo(() => document.createElement("div"), []);
    const root = useRef<Root | null>(null);
    useLayoutEffect(() => {
      root.current ??= createRoot(host);
      root.current.render(<>{children}</>);
    });
    useInsertionEffect(
      () => () => {
        const r = root.current;
        root.current = null;
        fiber.inner = r;
      },
      [],
    );
    useLayoutEffect(() => {
      fiber.inner = {
        unmount: () => {
          const r = root.current;
          root.current = null;
          r?.unmount();
        },
      };
    }, []);
    return null;
  },
  useFrame: () => undefined,
  useThree: (select: (s: unknown) => unknown) => select(fiber.state),
}));
vi.mock("./TargetLayer", () => ({ TargetLayer: () => null }));

const kits = vi.hoisted(() => ({ made: [] as RendererKit[] }));
vi.mock("@kc/game-renderer", async (importOriginal) => {
  const real = await importOriginal<typeof import("@kc/game-renderer")>();
  return {
    ...real,
    createRendererKit: (options?: Parameters<typeof real.createRendererKit>[0]) => {
      const kit = real.createRendererKit(options);
      const dispose = kit.dispose.bind(kit);
      kit.dispose = () => {
        if (!kit.disposed) fiber.order.push("kit");
        dispose();
      };
      kits.made.push(kit);
      return kit;
    },
  };
});

let rt: TestRuntime;
let scene: Scene;

describe("GameCanvas teardown", () => {
  beforeEach(() => {
    rt = makeTestRuntime();
    scene = new Scene();
    fiber.state = {
      scene,
      gl: {
        shadowMap: { enabled: true },
        setPixelRatio: () => undefined,
        compileAsync: () => Promise.resolve(),
        getRenderTarget: () => null,
        info: { programs: null },
      },
      camera: new OrthographicCamera(),
      size: { width: 1280, height: 720 },
    };
    fiber.order.length = 0;
    kits.made.length = 0;
    const itemsDispose = ItemLayer.prototype.dispose;
    vi.spyOn(ItemLayer.prototype, "dispose").mockImplementation(function (this: ItemLayer) {
      fiber.order.push("kitchen");
      itemsDispose.call(this);
    });
  });
  afterEach(() => {
    rt.dispose();
    vi.restoreAllMocks();
  });

  async function mountCanvas() {
    const view = render(<GameCanvas runtime={rt.runtime} />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(scene.getObjectByName("kitchen")).toBeDefined();
    return view;
  }

  it("is clean when the kit is disposed before the scene tree (R3F's deferred unmount)", async () => {
    const { unmount } = await mountCanvas();
    const error = vi.spyOn(console, "error");
    const warn = vi.spyOn(console, "warn");
    unmount();
    expect(fiber.order).toEqual(["kit"]);
    await act(async () => {
      fiber.inner?.unmount();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(fiber.order).toEqual(["kit", "kitchen"]);
    expect(scene.children).toEqual([]);
    expect((rt.runtime as unknown as { listeners: Set<unknown> }).listeners.size).toBe(0);
    expect(error).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it("is clean when the scene tree goes before the kit", async () => {
    const { unmount } = await mountCanvas();
    const error = vi.spyOn(console, "error");
    const warn = vi.spyOn(console, "warn");
    await act(async () => {
      fiber.inner?.unmount();
      await new Promise((r) => setTimeout(r, 0));
    });
    unmount();
    expect(fiber.order).toEqual(["kitchen", "kit"]);
    expect(scene.children).toEqual([]);
    expect(kits.made.at(-1)?.disposed).toBe(true);
    expect((rt.runtime as unknown as { listeners: Set<unknown> }).listeners.size).toBe(0);
    expect(error).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("leaveStill", () => {
  const paper = { drawImage: vi.fn() };
  const mount = () => {
    const host = document.createElement("div");
    const canvas = document.createElement("canvas");
    host.append(canvas);
    return { host, canvas };
  };
  beforeEach(() => {
    Element.prototype.animate = vi.fn() as never;
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(paper as never);
  });
  afterEach(() => {
    delete (Element.prototype as { animate?: unknown }).animate;
    vi.restoreAllMocks();
  });

  it("draws the last frame again and puts a copy of it in the canvas's place", () => {
    const { host, canvas } = mount();
    const draw = vi.fn();
    leaveStill(canvas, draw);
    expect(draw).toHaveBeenCalledTimes(1);
    expect(paper.drawImage).toHaveBeenCalledWith(canvas, 0, 0);
    expect(host.children).toHaveLength(1);
    expect(host.firstChild).not.toBe(canvas);
  });

  it("leaves the canvas alone when the last frame cannot be drawn", () => {
    const { host, canvas } = mount();
    leaveStill(canvas, () => {
      throw new Error("context lost");
    });
    expect(host.firstChild).toBe(canvas);
  });
});
