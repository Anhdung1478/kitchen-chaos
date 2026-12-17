import { render } from "@testing-library/react";
import { QUALITY_PRESETS, type RendererKit } from "@kc/game-renderer";
import { StrictMode } from "react";
import { OrthographicCamera } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { activeGraphics } from "../game/graphicsInfo";
import { useSettings } from "../state/settings";
import { latestFrame } from "./frameBus";
import { useMatchHud } from "../state/matchHud";
import { GameCanvas, sceneMayHold } from "./GameCanvas";
import { KitContext, useRendererKit } from "./kit";
import { RuntimeDriver } from "./RuntimeDriver";
import { thumbnails } from "./thumbnails";
import { makeTestRuntime, type TestRuntime } from "./testing/testRuntime";

type FrameCallback = (state: { camera: OrthographicCamera }, dt: number) => void;

const fiber = vi.hoisted(() => ({
  frames: [] as { cb: unknown; priority: number | undefined }[],
  onCreated: undefined as
    ((s: { gl: { debug: { checkShaderErrors: boolean } } }) => void) | undefined,
}));

vi.mock("@react-three/fiber", () => ({
  Canvas: (p: {
    shadows?: unknown;
    frameloop?: string;
    orthographic?: boolean;
    dpr?: unknown;
    gl?: { antialias?: boolean };
    onCreated?: (s: { gl: { debug: { checkShaderErrors: boolean } } }) => void;
  }) => {
    fiber.onCreated = p.onCreated;
    return (
      <div
        data-testid="r3f-canvas"
        data-shadows={String(p.shadows)}
        data-frameloop={p.frameloop}
        data-orthographic={String(p.orthographic)}
        data-dpr={JSON.stringify(p.dpr)}
        data-antialias={String(p.gl?.antialias)}
      />
    );
  },
  useFrame: (cb: unknown, priority?: number) => {
    fiber.frames.push({ cb, priority });
  },
  useThree: () => undefined,
}));

const kits = vi.hoisted(() => ({ made: [] as import("@kc/game-renderer").RendererKit[] }));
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

  it.each([
    ["production", false],
    ["development", true],
    ["test", true],
  ] as const)(
    "lets three read shader logs in a %s build: %s (reading one waits for the GPU)",
    (mode, on) => {
      vi.stubEnv("MODE", mode);
      try {
        rt = makeTestRuntime();
        render(<GameCanvas runtime={rt.runtime} />);
        const gl = { debug: { checkShaderErrors: !on } };
        fiber.onCreated?.({ gl });
        expect(gl.debug.checkShaderErrors).toBe(on);
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );

  it("holds the icon service until the shown scene has settled, and lets go on unmount", () => {
    const held = vi.spyOn(thumbnails, "setHeld");
    rt = makeTestRuntime();
    const { unmount } = render(<GameCanvas runtime={rt.runtime} />);
    expect(held).toHaveBeenLastCalledWith(true);
    unmount();
    expect(held).toHaveBeenLastCalledWith(false);
    held.mockRestore();
  });

  it("lets the warm-up hold the scene back before play only", () => {
    const phases = [
      ["none", true],
      ["countdown", true],
      ["playing", false],
      ["ended", false],
    ] as const;
    try {
      for (const [phase, holds] of phases) {
        useMatchHud.setState({ phase } as Partial<ReturnType<typeof useMatchHud.getState>>);
        expect(sceneMayHold()).toBe(holds);
      }
    } finally {
      useMatchHud.setState({ phase: "none" } as Partial<ReturnType<typeof useMatchHud.getState>>);
    }
  });
});

describe("GameCanvas quality", () => {
  const setQuality = (quality: "low" | "medium" | "high") => {
    const v = useSettings.getState().value;
    useSettings.setState({ value: { ...v, graphics: { ...v.graphics, quality } } });
  };
  const original = useSettings.getState().value;
  afterEach(() => {
    useSettings.setState({ value: original });
    fiber.frames.length = 0;
    kits.made.length = 0;
    rt?.dispose();
    rt = null;
  });

  it("has no antialiasing, reports no shadow pass and a pixel ratio of 1 at low quality", () => {
    setQuality("low");
    rt = makeTestRuntime();
    const { getByTestId, unmount } = render(<GameCanvas runtime={rt.runtime} />);
    const canvas = getByTestId("r3f-canvas");
    expect(canvas).toHaveAttribute("data-antialias", "false");
    // The canvas always asks for percentage shadows; the shadow pass itself follows the preset.
    expect(canvas).toHaveAttribute("data-shadows", "percentage");
    expect(canvas).toHaveAttribute("data-dpr", "[1,1]");
    expect(activeGraphics()).toEqual({
      quality: "low",
      antialias: false,
      shadows: false,
      maxPixelRatio: 1,
    });
    unmount();
    expect(activeGraphics()).toBeNull();
  });

  it("antialiases and casts percentage shadows at high quality", () => {
    setQuality("high");
    rt = makeTestRuntime();
    const { getByTestId, unmount } = render(<GameCanvas runtime={rt.runtime} />);
    const canvas = getByTestId("r3f-canvas");
    expect(canvas).toHaveAttribute("data-antialias", "true");
    expect(canvas).toHaveAttribute("data-shadows", "percentage");
    expect(canvas).toHaveAttribute(
      "data-dpr",
      JSON.stringify([1, QUALITY_PRESETS.high.maxPixelRatio]),
    );
    expect(activeGraphics()?.quality).toBe("high");
    unmount();
  });
});

describe("GameCanvas reduced motion", () => {
  type Handler = (e: { matches: boolean }) => void;
  const handlers = new Set<Handler>();
  const stub = (matches: boolean) => {
    vi.stubGlobal("matchMedia", () => ({
      matches,
      addEventListener: (_: string, h: Handler) => handlers.add(h),
      removeEventListener: (_: string, h: Handler) => handlers.delete(h),
    }));
  };
  afterEach(() => {
    vi.unstubAllGlobals();
    handlers.clear();
    fiber.frames.length = 0;
    kits.made.length = 0;
    rt?.dispose();
    rt = null;
  });

  it("makes the kit with the operating system's preference", () => {
    stub(true);
    rt = makeTestRuntime();
    const { unmount } = render(<GameCanvas runtime={rt.runtime} />);
    expect(kits.made[0]?.reducedMotion).toBe(true);
    unmount();
    stub(false);
    kits.made.length = 0;
    render(<GameCanvas runtime={rt.runtime} />);
    expect(kits.made[0]?.reducedMotion).toBe(false);
  });

  it("follows a change of the preference while the match is open, and stops on unmount", () => {
    stub(false);
    rt = makeTestRuntime();
    const { unmount } = render(<GameCanvas runtime={rt.runtime} />);
    const kit = kits.made[0];
    expect(handlers.size).toBe(1);
    for (const h of [...handlers]) h({ matches: true });
    expect(kit?.reducedMotion).toBe(true);
    for (const h of [...handlers]) h({ matches: false });
    expect(kit?.reducedMotion).toBe(false);
    expect(kits.made).toHaveLength(1);
    unmount();
    expect(handlers.size).toBe(0);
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
