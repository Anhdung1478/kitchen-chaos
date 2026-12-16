import { render } from "@testing-library/react";
import type { RendererKit } from "@kc/game-renderer";
import { StrictMode } from "react";
import { OrthographicCamera } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { latestFrame } from "./frameBus";
import { GameCanvas } from "./GameCanvas";
import { KitContext, useRendererKit } from "./kit";
import { RuntimeDriver } from "./RuntimeDriver";
import { makeTestRuntime, type TestRuntime } from "./testing/testRuntime";

type FrameCallback = (state: { camera: OrthographicCamera }, dt: number) => void;

const fiber = vi.hoisted(() => ({
  frames: [] as { cb: unknown; priority: number | undefined }[],
}));

vi.mock("@react-three/fiber", () => ({
  Canvas: (p: { shadows?: unknown; frameloop?: string; orthographic?: boolean }) => (
    <div
      data-testid="r3f-canvas"
      data-shadows={String(p.shadows)}
      data-frameloop={p.frameloop}
      data-orthographic={String(p.orthographic)}
    />
  ),
  useFrame: (cb: unknown, priority?: number) => {
    fiber.frames.push({ cb, priority });
  },
  useThree: () => undefined,
}));

const kits = vi.hoisted(() => ({ made: [] as { readonly disposed: boolean }[] }));
vi.mock("@kc/game-renderer", async (importOriginal) => {
  const real = await importOriginal<typeof import("@kc/game-renderer")>();
  return {
    ...real,
    createRendererKit: (options?: Parameters<typeof real.createRendererKit>[0]) => {
      const kit = real.createRendererKit(options);
      kits.made.push(kit);
      return kit;
    },
  };
});

let rt: TestRuntime | null = null;

describe("GameCanvas", () => {
  afterEach(() => {
    fiber.frames.length = 0;
    kits.made.length = 0;
    rt?.dispose();
    rt = null;
  });

  it("makes one renderer kit, an orthographic always-on canvas with percentage shadows, and disposes the kit on unmount", () => {
    rt = makeTestRuntime();
    const { getByTestId, unmount } = render(<GameCanvas runtime={rt.runtime} />);
    const canvas = getByTestId("r3f-canvas");
    expect(canvas).toHaveAttribute("data-shadows", "percentage");
    expect(canvas).toHaveAttribute("data-frameloop", "always");
    expect(canvas).toHaveAttribute("data-orthographic", "true");
    expect(kits.made).toHaveLength(1);
    expect(kits.made[0]?.disposed).toBe(false);
    unmount();
    expect(kits.made[0]?.disposed).toBe(true);
  });
});

describe("GameCanvas under StrictMode", () => {
  afterEach(() => {
    fiber.frames.length = 0;
    kits.made.length = 0;
    rt?.dispose();
    rt = null;
  });

  it("disposes the kit of the discarded first mount and keeps the second one live", () => {
    rt = makeTestRuntime();
    const { unmount } = render(
      <StrictMode>
        <GameCanvas runtime={rt.runtime} />
      </StrictMode>,
    );
    expect(kits.made).toHaveLength(2);
    expect(kits.made[0]?.disposed).toBe(true);
    expect(kits.made[1]?.disposed).toBe(false);
    unmount();
    expect(kits.made[1]?.disposed).toBe(true);
  });
});

describe("RuntimeDriver", () => {
  afterEach(() => {
    fiber.frames.length = 0;
    rt?.dispose();
    rt = null;
  });

  it("runs before default callbacks: one runtime frame, published, then kit.update with the real camera", () => {
    rt = makeTestRuntime();
    const update = vi.fn<RendererKit["update"]>();
    const kit = { update } as Partial<RendererKit> as RendererKit;
    render(
      <KitContext.Provider value={kit}>
        <RuntimeDriver runtime={rt.runtime} />
      </KitContext.Provider>,
    );
    expect(fiber.frames).toHaveLength(1);
    const entry = fiber.frames[0];
    expect(entry?.priority).toBe(-1);
    const frameSpy = vi.spyOn(rt.runtime, "frame");
    const camera = new OrthographicCamera();
    (entry?.cb as FrameCallback)({ camera }, 0.016);
    expect(frameSpy).toHaveBeenCalledTimes(1);
    expect(latestFrame()).toBe(frameSpy.mock.results[0]?.value);
    expect(latestFrame()?.chefs).toHaveLength(2);
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith(0.016, camera);
  });

  it("clears the latest frame when it unmounts", () => {
    rt = makeTestRuntime();
    const kit = { update: vi.fn() } as Partial<RendererKit> as RendererKit;
    const { unmount } = render(
      <KitContext.Provider value={kit}>
        <RuntimeDriver runtime={rt.runtime} />
      </KitContext.Provider>,
    );
    (fiber.frames[0]?.cb as FrameCallback)({ camera: new OrthographicCamera() }, 0.016);
    expect(latestFrame()).not.toBeNull();
    unmount();
    expect(latestFrame()).toBeNull();
  });
});

describe("useRendererKit", () => {
  it("throws outside GameCanvas", () => {
    function Probe() {
      useRendererKit();
      return null;
    }
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() => render(<Probe />)).toThrow(/GameCanvas/);
  });
});
