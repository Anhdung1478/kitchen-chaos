import type { LevelView } from "@kc/game-renderer";
import { render } from "@testing-library/react";
import {
  BoxGeometry,
  DirectionalLight,
  Fog,
  Mesh,
  MeshDepthMaterial,
  MeshStandardMaterial,
  NeutralToneMapping,
  NoToneMapping,
  type Object3D,
  OrthographicCamera,
  Scene,
  ShaderMaterial,
  WebGLRenderTarget,
} from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { failedProgramCount, programCount, reportWarmup, warmupDone } from "../game/graphicsInfo";
import { MAX_HOLD_MS, ShaderWarmup, WARMUP_RENDER_PRIORITY } from "./ShaderWarmup";
import { programsReady } from "./ShaderWarmupPrograms";

const fiber = vi.hoisted(() => ({
  state: null as unknown,
  frames: [] as { cb: () => void; priority: number | undefined }[],
}));
vi.mock("@react-three/fiber", () => ({
  useThree: (select: (s: unknown) => unknown) => select(fiber.state),
  useFrame: (cb: () => void, priority?: number) => {
    fiber.frames.push({ cb, priority });
  },
}));

interface CompileCall {
  root: Object3D;
  target: unknown;
  lights: Scene | undefined;
  /** The materials of the meshes the call walks, taken during the call. */
  materials: unknown[];
}

const view = {} as LevelView;
const view2 = {} as LevelView;
let bound: unknown;
let calls: CompileCall[];
let ready: boolean;
let throwOnCompile: boolean;
/** The renderer's tone mapping at each draw. */
let toneMappings: number[];
let gl: {
  compile: ReturnType<typeof vi.fn>;
  render: ReturnType<typeof vi.fn>;
  setRenderTarget: ReturnType<typeof vi.fn>;
  getRenderTarget: () => unknown;
  info: { programs: object[] };
  debug: { checkShaderErrors: boolean };
  getContext: () => object;
  toneMapping: number;
};
/** Programs (by their `program` handle) whose link fails. */
let unlinked: Set<string>;
let scene: Scene;
let camera: OrthographicCamera;
let caster: Mesh;
let composer: { passes: object[] } | null | undefined;
let mayHold: boolean;
let onPresented: ReturnType<typeof vi.fn<(presented: boolean) => void>>;
let onComposerWarm: ReturnType<typeof vi.fn<() => void>>;

beforeEach(() => {
  bound = null;
  calls = [];
  ready = false;
  throwOnCompile = false;
  toneMappings = [];
  unlinked = new Set();
  composer = null;
  mayHold = true;
  onPresented = vi.fn<(presented: boolean) => void>();
  onComposerWarm = vi.fn<() => void>();
  fiber.frames = [];
  scene = new Scene();
  scene.fog = new Fog(0xffffff);
  scene.add(new DirectionalLight());
  caster = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
  caster.castShadow = true;
  scene.add(caster);
  scene.add(new Mesh(new BoxGeometry(), new MeshStandardMaterial()));
  camera = new OrthographicCamera();
  gl = {
    compile: vi.fn((root: Object3D, _camera: unknown, lights?: Scene) => {
      if (throwOnCompile) throw new Error("boom");
      const materials: unknown[] = [];
      root.traverse((o) => {
        if ((o as Mesh).isMesh) materials.push((o as Mesh).material);
      });
      calls.push({ root, target: bound, lights, materials });
    }),
    render: vi.fn(() => toneMappings.push(gl.toneMapping)),
    toneMapping: NoToneMapping,
    setRenderTarget: vi.fn((t: unknown) => {
      bound = t;
    }),
    getRenderTarget: () => bound,
    info: {
      programs: [
        { isReady: () => ready, program: "p0", name: "matte", type: "MeshStandardMaterial" },
        { program: "p1", name: "", type: "ShaderMaterial" },
        { isReady: () => true, program: "p2", name: "unlit", type: "MeshBasicMaterial" },
      ],
    },
    debug: { checkShaderErrors: false },
    getContext: () => ({
      getProgramParameter: (program: string) => !unlinked.has(program),
      getProgramInfoLog: () => "link error",
    }),
  };
  fiber.state = { gl, scene, camera };
});
afterEach(() => reportWarmup(false));

/** Runs every frame callback once, as R3F does each frame. */
function frame(times = 1): void {
  for (let i = 0; i < times; i += 1) for (const f of [...fiber.frames]) f.cb();
}

const mount = (
  props: {
    levelView?: LevelView | null;
    shadows?: boolean;
    post?: boolean;
    waiting?: boolean;
  } = {},
) => {
  fiber.frames = [];
  return (
    <ShaderWarmup
      levelView={props.levelView === undefined ? view : props.levelView}
      shadows={props.shadows ?? false}
      postprocessing={props.post ?? false}
      composer={() => composer}
      mayHold={() => mayHold}
      onPresented={onPresented}
      composerWaiting={props.waiting ?? false}
      onComposerWarm={onComposerWarm}
    />
  );
};

/** The compile calls for the scene itself (not the shadow pass or the composer). */
const sceneCompiles = () => calls.filter((c) => c.root === scene);

describe("ShaderWarmup", () => {
  it("draws the canvas itself: its frame callback outranks R3F's own render", () => {
    render(mount());
    expect(fiber.frames.map((f) => f.priority)).toEqual([WARMUP_RENDER_PRIORITY]);
    expect(WARMUP_RENDER_PRIORITY).toBeGreaterThan(0);
  });

  it("does nothing until the level exists", () => {
    render(mount({ levelView: null }));
    frame(3);
    expect(gl.compile).not.toHaveBeenCalled();
    expect(gl.render).not.toHaveBeenCalled();
    expect(onPresented).not.toHaveBeenCalled();
  });

  it("issues the scene's programs on the first frame with the level, and not again", () => {
    const { rerender } = render(mount());
    expect(gl.compile).not.toHaveBeenCalled();
    frame();
    expect(sceneCompiles()).toHaveLength(1);
    expect(gl.compile).toHaveBeenCalledWith(scene, camera);
    rerender(mount());
    frame(3);
    expect(sceneCompiles()).toHaveLength(1);
  });

  it("holds the scene back while a program is still compiling, then draws it once all are ready", () => {
    render(mount());
    frame(3);
    expect(gl.render).not.toHaveBeenCalled();
    expect(onPresented).not.toHaveBeenCalled();
    ready = true;
    frame();
    expect(onPresented).toHaveBeenCalledWith(true);
    expect(gl.render).toHaveBeenCalledWith(scene, camera);
    frame();
    expect(gl.render).toHaveBeenCalledTimes(2);
  });

  it("shows the scene anyway once play has started (or on a rejoin), compiled or not", () => {
    render(mount());
    frame();
    expect(gl.render).not.toHaveBeenCalled();
    mayHold = false;
    frame();
    expect(onPresented).toHaveBeenCalledWith(true);
    expect(gl.render).toHaveBeenCalledTimes(1);
  });

  it("never holds the scene longer than MAX_HOLD_MS", () => {
    const now = vi.spyOn(performance, "now").mockReturnValue(1000);
    try {
      render(mount());
      frame();
      now.mockReturnValue(1000 + MAX_HOLD_MS - 1);
      frame();
      expect(gl.render).not.toHaveBeenCalled();
      now.mockReturnValue(1000 + MAX_HOLD_MS);
      frame();
      expect(gl.render).toHaveBeenCalledTimes(1);
    } finally {
      now.mockRestore();
    }
  });

  it("counts the cap from the level's first frame: toggling shadows or the composer during the hold does not extend it", () => {
    const now = vi.spyOn(performance, "now").mockReturnValue(1000);
    try {
      const { rerender } = render(mount());
      frame();
      now.mockReturnValue(1000 + MAX_HOLD_MS - 10);
      rerender(mount({ shadows: true }));
      frame();
      expect(gl.render).not.toHaveBeenCalled();
      now.mockReturnValue(1000 + MAX_HOLD_MS);
      frame();
      expect(gl.render).toHaveBeenCalledTimes(1);
    } finally {
      now.mockRestore();
    }
  });

  it("reports a program whose link failed, counts it in the debug hook, and never claims warmed up", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      unlinked.add("p1");
      ready = true;
      render(mount());
      frame(6);
      expect(error).toHaveBeenCalledTimes(1);
      expect(String(error.mock.calls[0]?.[0])).toContain("ShaderMaterial");
      expect(failedProgramCount()).toBe(1);
      expect(warmupDone()).toBe(false);
      // Each program is read once, not every frame.
      frame(3);
      expect(error).toHaveBeenCalledTimes(1);
    } finally {
      error.mockRestore();
    }
  });

  it("reads a program's link status only once it is ready, and leaves the logging to three when it reads the logs itself", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const read = vi.fn((program: string) => !unlinked.has(program));
    gl.getContext = () => ({ getProgramParameter: read, getProgramInfoLog: () => "" });
    gl.debug.checkShaderErrors = true;
    try {
      unlinked.add("p0");
      mayHold = false;
      render(mount());
      frame(2);
      expect(read.mock.calls.map((c) => c[0])).not.toContain("p0");
      ready = true;
      frame();
      expect(read.mock.calls.map((c) => c[0])).toContain("p0");
      expect(failedProgramCount()).toBe(1);
      expect(error).not.toHaveBeenCalled();
    } finally {
      error.mockRestore();
    }
  });

  it("compiles with no render target bound when there is no composer, and binds its target once at mount", () => {
    render(mount({ post: false }));
    // Bound and released at mount: the first bind is the one that queries the driver.
    expect(gl.setRenderTarget.mock.calls.map((c) => c[0] instanceof WebGLRenderTarget)).toEqual([
      true,
      false,
    ]);
    frame();
    expect(sceneCompiles().map((c) => c.target)).toEqual([null]);
  });

  it("binds its private target while compiling the scene for the composer, then restores", () => {
    composer = { passes: [{}, {}] };
    render(mount({ post: true }));
    frame();
    expect(sceneCompiles()[0]?.target).toBeInstanceOf(WebGLRenderTarget);
    expect(bound).toBeNull();
  });

  it("issues the composer's pass programs once it has its effect passes, and holds until then", () => {
    ready = true;
    const effect = new ShaderMaterial();
    const toScreen = new ShaderMaterial();
    render(mount({ post: true }));
    frame(2);
    expect(onPresented).not.toHaveBeenCalled();
    composer = { passes: [{ screen: new Mesh(new BoxGeometry(), new ShaderMaterial()) }] };
    frame();
    expect(onPresented).not.toHaveBeenCalled();
    composer = {
      passes: [
        { screen: new Mesh(new BoxGeometry(), effect) },
        { screen: new Mesh(new BoxGeometry(), toScreen), renderToScreen: true },
      ],
    };
    frame();
    const passCalls = calls.filter((c) => c.root !== scene);
    expect(passCalls.map((c) => [c.materials[0], c.target instanceof WebGLRenderTarget])).toEqual([
      [effect, true],
      [toScreen, true],
      [toScreen, false],
    ]);
    expect(onPresented).toHaveBeenCalledWith(true);
    // The composer draws at High: the warm-up never draws the scene itself then.
    frame(3);
    expect(gl.render).not.toHaveBeenCalled();
  });

  it("issues the shadow pass's depth programs for the casters only, without fog, at shadow qualities", () => {
    render(mount({ shadows: true }));
    frame();
    const depth = calls.filter((c) => c.root !== scene);
    // One call per side the shared depth material may take.
    expect(depth).toHaveLength(3);
    for (const c of depth) {
      expect(c.target).toBeInstanceOf(WebGLRenderTarget);
      expect(c.materials).toHaveLength(1);
      expect(c.materials[0]).toBeInstanceOf(MeshDepthMaterial);
      expect(c.lights?.fog ?? null).toBeNull();
      const lights: Object3D[] = [];
      c.lights?.traverseVisible((o) => lights.push(o));
      expect(lights).toHaveLength(1);
      expect(lights[0]).toBeInstanceOf(DirectionalLight);
    }
    expect(new Set(depth.map((c) => (c.materials[0] as MeshDepthMaterial).side)).size).toBe(3);
    // The caster has its own material back.
    expect(caster.material).toBeInstanceOf(MeshStandardMaterial);
    expect(bound).toBeNull();
  });

  it("issues no depth programs without the shadow pass", () => {
    render(mount({ shadows: false }));
    frame();
    expect(calls.filter((c) => c.root !== scene)).toHaveLength(0);
  });

  it("restores the render target and still shows the scene when a compile throws", () => {
    throwOnCompile = true;
    composer = { passes: [{}, {}] };
    render(mount({ post: true, shadows: true }));
    expect(() => frame()).not.toThrow();
    expect(bound).toBeNull();
    ready = true;
    frame();
    expect(onPresented).toHaveBeenCalledWith(true);
  });

  it("issues again when the shadow pass or the composer is toggled, without hiding the scene", () => {
    ready = true;
    const { rerender } = render(mount());
    frame();
    rerender(mount({ shadows: true }));
    frame();
    expect(sceneCompiles()).toHaveLength(2);
    rerender(mount({ shadows: true, post: true }));
    frame();
    // Bound to the composer's target, and (shown, mid-match) for the plain draw while it waits.
    expect(sceneCompiles()).toHaveLength(4);
    expect(onPresented.mock.calls).toEqual([[true]]);
  });

  it("switching to High mid-match before the composer exists (its ref still undefined) does not throw, and warms the composer once it does", () => {
    ready = true;
    const { rerender } = render(mount());
    frame(4);
    expect(warmupDone()).toBe(true);
    // @react-three/postprocessing leaves the ref undefined until its composer is made.
    composer = undefined;
    rerender(mount({ post: true, waiting: true }));
    expect(() => frame(5)).not.toThrow();
    expect(warmupDone()).toBe(false);
    // The composer may not draw yet (GameCanvas keeps it disabled until told).
    expect(onComposerWarm).not.toHaveBeenCalled();
    const effect = new ShaderMaterial();
    composer = {
      passes: [{}, { screen: new Mesh(new BoxGeometry(), effect), renderToScreen: true }],
    };
    ready = false;
    frame();
    expect(calls.filter((c) => c.materials[0] === effect)).toHaveLength(2);
    expect(onComposerWarm).not.toHaveBeenCalled();
    ready = true;
    frame();
    expect(onComposerWarm).toHaveBeenCalledTimes(1);
    // GameCanvas enables the composer.
    rerender(mount({ post: true }));
    frame();
    expect(warmupDone()).toBe(true);
    expect(failedProgramCount()).toBe(0);
    // Issued once; not told again once the composer draws.
    frame(3);
    expect(calls.filter((c) => c.materials[0] === effect)).toHaveLength(2);
    expect(onComposerWarm).toHaveBeenCalledTimes(1);
    expect(onPresented.mock.calls).toEqual([[true]]);
  });

  it("draws the plain scene every frame while the composer waits, with the renderer's own tone mapping, then hands over", () => {
    ready = true;
    const { rerender } = render(mount({ shadows: true }));
    frame(4);
    const before = gl.render.mock.calls.length;
    composer = undefined;
    ready = false;
    rerender(mount({ shadows: true, post: true, waiting: true }));
    frame(3);
    // The plain scene's programs (as drawn without the composer) are issued again at the switch.
    expect(sceneCompiles().map((c) => c.target === null)).toEqual([true, false, true]);
    expect(gl.render).toHaveBeenCalledTimes(before + 3);
    // The mounted composer turns tone mapping off; the plain draw puts the renderer's own back.
    expect(toneMappings.slice(-3)).toEqual([
      NeutralToneMapping,
      NeutralToneMapping,
      NeutralToneMapping,
    ]);
    expect(gl.toneMapping).toBe(NoToneMapping);
    composer = { passes: [{}, {}] };
    ready = true;
    frame();
    expect(onComposerWarm).toHaveBeenCalled();
    // Still drawn in the frame it is told (the composer is enabled at the next commit).
    expect(gl.render).toHaveBeenCalledTimes(before + 4);
    rerender(mount({ shadows: true, post: true }));
    frame(3);
    expect(gl.render).toHaveBeenCalledTimes(before + 4);
  });

  it("tells a waiting composer it may draw even when High, Low, High landed between two frames", () => {
    ready = true;
    composer = { passes: [{}, {}] };
    const { rerender } = render(mount({ post: true }));
    frame(4);
    // Off and on again before any frame: the warm-up never sees the composer go.
    rerender(mount({ post: false }));
    rerender(mount({ post: true, waiting: true }));
    frame();
    expect(onComposerWarm).toHaveBeenCalledTimes(1);
    expect(gl.render).toHaveBeenCalledTimes(1);
    // Told every frame until GameCanvas lets it draw.
    frame();
    expect(onComposerWarm).toHaveBeenCalledTimes(2);
  });

  it("tells a waiting composer after MAX_HOLD_MS even when its programs never become ready", () => {
    const now = vi.spyOn(performance, "now").mockReturnValue(1000);
    try {
      ready = true;
      const { rerender } = render(mount());
      frame(4);
      ready = false;
      composer = { passes: [{}, {}] };
      rerender(mount({ post: true, waiting: true }));
      frame();
      now.mockReturnValue(1000 + MAX_HOLD_MS - 1);
      frame();
      expect(onComposerWarm).not.toHaveBeenCalled();
      now.mockReturnValue(1000 + MAX_HOLD_MS);
      frame();
      expect(onComposerWarm).toHaveBeenCalledTimes(1);
    } finally {
      now.mockRestore();
    }
  });

  it("holds a new level back again and resets the warmed-up flag first", () => {
    ready = true;
    const { rerender } = render(mount());
    frame(4);
    expect(warmupDone()).toBe(true);
    ready = false;
    rerender(mount({ levelView: view2 }));
    expect(warmupDone()).toBe(false);
    frame();
    expect(onPresented.mock.calls).toEqual([[true], [false]]);
    expect(sceneCompiles()).toHaveLength(2);
    const draws = gl.render.mock.calls.length;
    frame();
    expect(gl.render).toHaveBeenCalledTimes(draws);
  });

  it("reports warmed up only once the scene has been drawn for a few frames with every program ready", () => {
    render(mount());
    frame(5);
    expect(warmupDone()).toBe(false);
    ready = true;
    frame(2);
    expect(warmupDone()).toBe(false);
    frame();
    expect(warmupDone()).toBe(true);
  });

  it("reports warmed up even when the scene was shown before its programs were ready, once they are", () => {
    mayHold = false;
    render(mount());
    frame(5);
    expect(gl.render).toHaveBeenCalled();
    expect(warmupDone()).toBe(false);
    ready = true;
    frame();
    expect(warmupDone()).toBe(true);
  });

  it("says the scene has settled once the GPU has finished its first shown frames, once per level", () => {
    const fence = { signaled: false };
    const base = gl.getContext();
    gl.getContext = () => ({
      ...base,
      fenceSync: () => ({ fence: true }),
      getSyncParameter: () => (fence.signaled ? 0x9119 : 0x9118),
      deleteSync: () => undefined,
    });
    const onSettled = vi.fn();
    ready = true;
    fiber.frames = [];
    const props = {
      levelView: view,
      shadows: false,
      postprocessing: false,
      onPresented,
      onSettled,
    };
    const { rerender } = render(<ShaderWarmup {...props} />);
    frame(5);
    expect(onSettled).not.toHaveBeenCalled();
    fence.signaled = true;
    frame();
    expect(onSettled).toHaveBeenCalledTimes(1);
    frame(3);
    expect(onSettled).toHaveBeenCalledTimes(1);
    fiber.frames = [];
    rerender(<ShaderWarmup {...props} levelView={view2} />);
    frame(5);
    expect(onSettled).toHaveBeenCalledTimes(2);
  });

  it("settles right after the first shown frames where there are no fences", () => {
    const onSettled = vi.fn();
    ready = true;
    fiber.frames = [];
    render(
      <ShaderWarmup
        levelView={view}
        shadows={false}
        postprocessing={false}
        onPresented={onPresented}
        onSettled={onSettled}
      />,
    );
    frame(3);
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it("lets the debug hook count the renderer's programs while mounted, and resets on unmount", () => {
    ready = true;
    const { unmount } = render(mount());
    frame(4);
    expect(programCount()).toBe(3);
    unmount();
    expect(programCount()).toBe(0);
    expect(warmupDone()).toBe(false);
  });

  it("frees its depth stand-ins and target only when the canvas goes", () => {
    const { unmount } = render(mount({ shadows: true }));
    frame();
    const standIn = calls.find((c) => c.root !== scene)?.materials[0] as MeshDepthMaterial;
    const target = calls.find((c) => c.root !== scene)?.target as WebGLRenderTarget;
    const freed = vi.fn();
    const targetFreed = vi.fn();
    standIn.addEventListener("dispose", freed);
    target.addEventListener("dispose", targetFreed);
    frame(3);
    expect(freed).not.toHaveBeenCalled();
    expect(targetFreed).not.toHaveBeenCalled();
    unmount();
    expect(freed).toHaveBeenCalled();
    expect(targetFreed).toHaveBeenCalled();
  });
});

describe("programsReady", () => {
  it("is true when every program that can say is ready, and false while one is not", () => {
    expect(programsReady({ info: { programs: [{}, { isReady: () => true }] } } as never)).toBe(
      true,
    );
    expect(programsReady({ info: { programs: [{ isReady: () => false }] } } as never)).toBe(false);
    expect(programsReady({ info: { programs: null } } as never)).toBe(true);
  });
});
