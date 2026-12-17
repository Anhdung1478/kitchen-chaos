import { createRendererKit, type IconStage, type RendererKit } from "@kc/game-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createWebGLBackend,
  MAX_LOSS_RETRIES,
  MAX_THUMBNAILS,
  renderSizeFor,
  scheduleIdle,
  ThumbnailService,
  type IconRenderer,
  type IdleBudget,
  type Scheduler,
  type ThumbnailBackend,
} from "./thumbnails";

function manualScheduler() {
  const queue: ((budget?: IdleBudget) => void)[] = [];
  const forced: boolean[] = [];
  const schedule: Scheduler = (cb, opts) => {
    queue.push(cb);
    forced.push(opts.force);
  };
  return {
    schedule,
    forced,
    get pending() {
      return queue.length;
    },
    runOne: (budget?: IdleBudget) => queue.shift()?.(budget),
  };
}

const kits: RendererKit[] = [];
function kit(): RendererKit {
  const k = createRendererKit({ quality: "low" });
  kits.push(k);
  return k;
}

/** A backend that behaves like a real one: after a loss it still hands back a (blank) image. */
function fakeBackend() {
  const state = { lost: false, lostDuringNext: false, renders: 0, disposed: 0 };
  const backend: ThumbnailBackend = {
    render() {
      state.renders += 1;
      if (state.lostDuringNext) {
        state.lost = true;
        state.lostDuringNext = false;
      }
      return state.lost ? "data:blank" : "data:x";
    },
    contextLost: () => state.lost,
    dispose() {
      state.disposed += 1;
    },
  };
  return { backend, state };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  while (kits.length) kits.pop()?.dispose();
});

describe("ThumbnailService basics", () => {
  it("renders a key once however often it is requested, one model per scheduled callback", () => {
    const { backend } = fakeBackend();
    const render = vi.spyOn(backend, "render");
    const sched = manualScheduler();
    const svc = new ThumbnailService(backend, kit(), sched.schedule);
    const seen = vi.fn();
    svc.subscribe(seen);
    svc.request("dish:banh-mi", 64);
    svc.request("dish:banh-mi", 64);
    expect(svc.get("dish:banh-mi", 64)).toBeNull();
    expect(render).not.toHaveBeenCalled();
    sched.runOne();
    expect(svc.get("dish:banh-mi", 64)).toBe("data:x");
    expect(render).toHaveBeenCalledTimes(1);
    expect(seen).toHaveBeenCalledTimes(1);
    svc.request("dish:banh-mi", 64);
    expect(sched.pending).toBe(0);
    svc.dispose();
  });

  it("renders one model per callback", () => {
    const { backend } = fakeBackend();
    const render = vi.spyOn(backend, "render");
    const sched = manualScheduler();
    const svc = new ThumbnailService(backend, kit(), sched.schedule);
    svc.request("dish:banh-mi", 128);
    svc.request("dish:pho-bo", 128);
    svc.request("chef:tomato", 128);
    sched.runOne();
    expect(render).toHaveBeenCalledTimes(1);
    expect(sched.pending).toBe(1);
    sched.runOne();
    sched.runOne();
    expect(render).toHaveBeenCalledTimes(3);
    svc.dispose();
  });

  it("with a null backend stays null and schedules nothing", () => {
    const sched = manualScheduler();
    const svc = new ThumbnailService(null, kit(), sched.schedule);
    svc.request("dish:banh-mi", 64);
    expect(sched.pending).toBe(0);
    expect(svc.get("dish:banh-mi", 64)).toBeNull();
  });

  it("keeps the fallback when a render fails or throws, and does not retry", () => {
    const render = vi.fn<ThumbnailBackend["render"]>().mockReturnValueOnce(null);
    render.mockImplementationOnce(() => {
      throw new Error("bad model");
    });
    const sched = manualScheduler();
    const svc = new ThumbnailService({ render }, kit(), sched.schedule);
    svc.request("dish:banh-mi", 64);
    svc.request("dish:pho-bo", 64);
    sched.runOne();
    sched.runOne();
    expect(svc.get("dish:banh-mi", 64)).toBeNull();
    expect(svc.get("dish:pho-bo", 64)).toBeNull();
    svc.request("dish:banh-mi", 64);
    expect(sched.pending).toBe(0);
    svc.dispose();
  });

  it("uses one canonical size per kind of icon", () => {
    expect(renderSizeFor("ingredient:rice:cooked")).toBe(64);
    expect(renderSizeFor("dish:banh-mi")).toBe(128);
    expect(renderSizeFor("chef:mango")).toBe(128);
  });

  it("is bounded: the oldest image is dropped past MAX_THUMBNAILS and can be asked for again", () => {
    const { backend } = fakeBackend();
    const sched = manualScheduler();
    const svc = new ThumbnailService(backend, kit(), sched.schedule);
    const spy = vi.spyOn(kit().registry, "isBlockout");
    spy.mockReturnValue(false);
    for (let i = 0; i < MAX_THUMBNAILS + 1; i += 1) {
      svc.request("chef:tomato", 1000 + i);
      sched.runOne();
    }
    expect(svc.get("chef:tomato", 1000)).toBeNull();
    expect(svc.get("chef:tomato", 1000 + MAX_THUMBNAILS)).toBe("data:x");
    svc.request("chef:tomato", 1000);
    expect(sched.pending).toBe(1);
    svc.dispose();
  });
});

describe("blockouts and unknown keys", () => {
  it("never renders a blockout: the dot stays, and no context is made for it", () => {
    const k = kit();
    vi.spyOn(k.registry, "isBlockout").mockReturnValue(true);
    const makeBackend = vi.fn(() => fakeBackend().backend);
    const sched = manualScheduler();
    const svc = new ThumbnailService(makeBackend, k, sched.schedule);
    svc.request("dish:banh-mi", 128);
    sched.runOne();
    expect(svc.get("dish:banh-mi", 128)).toBeNull();
    expect(makeBackend).not.toHaveBeenCalled();
    svc.dispose();
  });

  it("skips a malformed key", () => {
    const { backend } = fakeBackend();
    const render = vi.spyOn(backend, "render");
    const sched = manualScheduler();
    const svc = new ThumbnailService(backend, kit(), sched.schedule);
    svc.request("nonsense", 32);
    sched.runOne();
    expect(render).not.toHaveBeenCalled();
    expect(svc.get("nonsense", 32)).toBeNull();
    svc.dispose();
  });
});

describe("context loss", () => {
  function lazy() {
    const made: ReturnType<typeof fakeBackend>[] = [];
    const make = () => {
      const f = fakeBackend();
      made.push(f);
      return f.backend;
    };
    return { made, make };
  }

  it("a loss during the render is not cached: the backend is released and the icon retried on a new one", () => {
    const { made, make } = lazy();
    const sched = manualScheduler();
    const svc = new ThumbnailService(make, () => kit(), sched.schedule);
    svc.request("dish:banh-mi", 128);
    sched.runOne();
    expect(made).toHaveLength(1);
    made[0]!.state.lostDuringNext = true;
    svc.request("dish:pho-bo", 128);
    sched.runOne();
    expect(svc.get("dish:pho-bo", 128)).toBeNull();
    expect(made[0]!.state.disposed).toBe(1);
    expect(sched.pending).toBe(1);
    sched.runOne();
    expect(made).toHaveLength(2);
    expect(svc.get("dish:pho-bo", 128)).toBe("data:x");
    expect(svc.get("dish:banh-mi", 128)).toBe("data:x");
    svc.dispose();
  });

  it("a loss before the render is handled the same way", () => {
    const { made, make } = lazy();
    const sched = manualScheduler();
    const svc = new ThumbnailService(make, () => kit(), sched.schedule);
    svc.request("dish:banh-mi", 128);
    sched.runOne();
    made[0]!.state.lost = true;
    svc.request("dish:pho-bo", 128);
    sched.runOne();
    expect(made[0]!.state.renders).toBe(1);
    expect(svc.get("dish:pho-bo", 128)).toBeNull();
    sched.runOne();
    expect(svc.get("dish:pho-bo", 128)).toBe("data:x");
    svc.dispose();
  });

  it("gives up after MAX_LOSS_RETRIES and keeps the fallback", () => {
    const sched = manualScheduler();
    let made = 0;
    const svc = new ThumbnailService(
      () => {
        made += 1;
        const f = fakeBackend();
        f.state.lost = true;
        return f.backend;
      },
      () => kit(),
      sched.schedule,
    );
    svc.request("dish:banh-mi", 128);
    while (sched.pending > 0) sched.runOne();
    expect(made).toBe(MAX_LOSS_RETRIES + 1);
    expect(svc.get("dish:banh-mi", 128)).toBeNull();
    svc.dispose();
  });
});

describe("time budget", () => {
  it("waits when the idle callback has too little time, and runs when it has enough", () => {
    const { backend } = fakeBackend();
    const render = vi.spyOn(backend, "render");
    const sched = manualScheduler();
    const svc = new ThumbnailService(backend, kit(), sched.schedule);
    svc.request("dish:banh-mi", 128);
    sched.runOne({ timeRemaining: () => 2, didTimeout: false });
    expect(render).not.toHaveBeenCalled();
    expect(sched.pending).toBe(1);
    sched.runOne({ timeRemaining: () => 12, didTimeout: false });
    expect(render).toHaveBeenCalledTimes(1);
    svc.dispose();
  });

  it("runs on a timed-out deadline (only ever granted outside a match)", () => {
    const { backend } = fakeBackend();
    const sched = manualScheduler();
    const svc = new ThumbnailService(backend, kit(), sched.schedule);
    svc.request("dish:banh-mi", 128);
    sched.runOne({ timeRemaining: () => 0, didTimeout: true });
    expect(svc.get("dish:banh-mi", 128)).toBe("data:x");
    svc.dispose();
  });

  it("does not force the work while busy, and forces it when not", () => {
    const { backend } = fakeBackend();
    const sched = manualScheduler();
    const svc = new ThumbnailService(backend, kit(), sched.schedule);
    svc.request("dish:banh-mi", 128);
    svc.request("dish:pho-bo", 128);
    svc.setBusy(true);
    sched.runOne();
    svc.setBusy(false);
    sched.runOne();
    svc.setBusy(true);
    svc.request("chef:tomato", 128);
    expect(sched.forced).toEqual([true, false, false]);
    svc.dispose();
  });
});

describe("without requestIdleCallback", () => {
  it("renders nothing while busy and resumes at once when the match ends", () => {
    const { backend } = fakeBackend();
    const render = vi.spyOn(backend, "render");
    const held: ((budget?: IdleBudget) => void)[] = [];
    const schedule: Scheduler = (cb, { force }) => {
      if (!force) return false;
      held.push(cb);
      return true;
    };
    const svc = new ThumbnailService(backend, kit(), schedule);
    svc.setBusy(true);
    svc.request("dish:banh-mi", 128);
    svc.request("dish:pho-bo", 128);
    expect(held).toHaveLength(0);
    expect(render).not.toHaveBeenCalled();
    svc.setBusy(false);
    expect(held).toHaveLength(1);
    held.shift()?.();
    expect(svc.get("dish:banh-mi", 128)).toBe("data:x");
    held.shift()?.();
    expect(svc.get("dish:pho-bo", 128)).toBe("data:x");
    svc.dispose();
  });

  it("the real fallback schedules nothing while busy and spaces renders with a timer otherwise", () => {
    vi.useFakeTimers();
    vi.stubGlobal("requestIdleCallback", undefined);
    const cb = vi.fn();
    expect(scheduleIdle(cb, { force: false })).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(cb).not.toHaveBeenCalled();
    expect(scheduleIdle(cb, { force: true })).toBe(true);
    vi.advanceTimersByTime(10);
    expect(cb).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60);
    expect(cb).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it("setBusy(false) kicks a queue that nothing was scheduled for", () => {
    const { backend } = fakeBackend();
    const sched = manualScheduler();
    const svc = new ThumbnailService(backend, kit(), sched.schedule);
    svc.request("dish:banh-mi", 128);
    sched.runOne({ timeRemaining: () => 0, didTimeout: false });
    expect(sched.pending).toBe(1);
    sched.runOne({ timeRemaining: () => 0, didTimeout: false });
    svc.setBusy(true);
    svc.setBusy(false);
    expect(sched.pending).toBeGreaterThan(0);
    sched.runOne();
    expect(svc.get("dish:banh-mi", 128)).toBe("data:x");
    svc.dispose();
  });
});

describe("lifecycle", () => {
  it("creates the backend and kit lazily and releases them after being idle", () => {
    vi.useFakeTimers();
    const { backend, state } = fakeBackend();
    const makeBackend = vi.fn(() => backend);
    const created: RendererKit[] = [];
    const sched = manualScheduler();
    const svc = new ThumbnailService(
      makeBackend,
      () => {
        const k = createRendererKit({ quality: "low" });
        created.push(k);
        return k;
      },
      sched.schedule,
      { releaseAfterMs: 1000 },
    );
    expect(makeBackend).not.toHaveBeenCalled();
    svc.request("dish:banh-mi", 128);
    sched.runOne();
    vi.advanceTimersByTime(1001);
    expect(state.disposed).toBe(1);
    expect(created[0]?.disposed).toBe(true);
    expect(svc.get("dish:banh-mi", 128)).toBe("data:x");
    svc.request("chef:tomato", 128);
    sched.runOne();
    expect(makeBackend).toHaveBeenCalledTimes(2);
    svc.dispose();
    expect(created[1]?.disposed).toBe(true);
  });

  it("gives up for good, and frees the kit, when a lazy backend is unavailable", () => {
    const sched = manualScheduler();
    const created: RendererKit[] = [];
    const svc = new ThumbnailService(
      () => null,
      () => {
        const k = createRendererKit({ quality: "low" });
        created.push(k);
        return k;
      },
      sched.schedule,
    );
    svc.request("dish:banh-mi", 128);
    sched.runOne();
    expect(created[0]?.disposed).toBe(true);
    svc.request("dish:pho-bo", 128);
    expect(sched.pending).toBe(0);
    svc.dispose();
  });

  it("frees the kit when the backend factory throws", () => {
    const sched = manualScheduler();
    const created: RendererKit[] = [];
    const svc = new ThumbnailService(
      () => {
        throw new Error("no GL");
      },
      () => {
        const k = createRendererKit({ quality: "low" });
        created.push(k);
        return k;
      },
      sched.schedule,
    );
    svc.request("dish:banh-mi", 128);
    sched.runOne();
    expect(created[0]?.disposed).toBe(true);
    expect(svc.get("dish:banh-mi", 128)).toBeNull();
    svc.dispose();
  });

  it("does nothing when disposed while a callback is already scheduled", () => {
    const { backend } = fakeBackend();
    const render = vi.spyOn(backend, "render");
    const sched = manualScheduler();
    const svc = new ThumbnailService(backend, kit(), sched.schedule);
    svc.request("dish:banh-mi", 128);
    svc.dispose();
    sched.runOne();
    expect(render).not.toHaveBeenCalled();
    expect(sched.pending).toBe(0);
  });

  it("ignores requests after dispose", () => {
    const sched = manualScheduler();
    const svc = new ThumbnailService(fakeBackend().backend, kit(), sched.schedule);
    svc.dispose();
    svc.request("dish:banh-mi", 128);
    expect(sched.pending).toBe(0);
    svc.dispose();
  });
});

describe("createWebGLBackend", () => {
  it("is null where WebGL is unavailable (jsdom)", () => {
    expect(createWebGLBackend(kit())).toBeNull();
  });

  function seams() {
    const log: string[] = [];
    let lost = false;
    const renderer: IconRenderer = {
      domElement: document.createElement("canvas"),
      toneMapping: 0,
      toneMappingExposure: 0,
      outputColorSpace: "",
      setPixelRatio: () => log.push("ratio"),
      setClearColor: () => log.push("clear"),
      setSize: (w, h) => log.push(`size ${w}x${h}`),
      render: () => log.push("render"),
      getContext: () => ({ isContextLost: () => lost }),
      dispose: () => log.push("renderer.dispose"),
      forceContextLoss: () => log.push("forceContextLoss"),
    };
    vi.spyOn(renderer.domElement, "toDataURL").mockImplementation(() => {
      log.push("toDataURL");
      return "data:image/png;base64,AAAA";
    });
    const stage = {
      scene: { background: "x" },
      camera: {},
      frame: () => log.push("frame"),
      dispose: () => log.push("stage.dispose"),
    } as unknown as IconStage;
    return {
      log,
      lose: () => {
        lost = true;
      },
      renderer,
      stage,
      options: { createRenderer: () => renderer, createStage: () => stage },
    };
  }

  it("sets up, renders in order, drops the stage background and disposes stage before renderer", () => {
    const s = seams();
    const backend = createWebGLBackend(kit(), s.options);
    expect(backend).not.toBeNull();
    expect((s.stage.scene as { background: unknown }).background).toBeNull();
    expect(backend?.render({} as never, 128)).toBe("data:image/png;base64,AAAA");
    expect(s.log).toEqual(["ratio", "clear", "size 128x128", "frame", "render", "toDataURL"]);
    s.log.length = 0;
    backend?.dispose?.();
    expect(s.log).toEqual(["stage.dispose", "renderer.dispose", "forceContextLoss"]);
  });

  it("reports a lost context and returns no image for it", () => {
    const s = seams();
    const backend = createWebGLBackend(kit(), s.options);
    s.lose();
    expect(backend?.contextLost?.()).toBe(true);
    expect(backend?.render({} as never, 128)).toBeNull();
  });

  it("notes a webglcontextlost event on the canvas", () => {
    const s = seams();
    const backend = createWebGLBackend(kit(), s.options);
    const event = new Event("webglcontextlost", { cancelable: true });
    s.renderer.domElement.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(backend?.contextLost?.()).toBe(true);
  });

  it("is null when the renderer cannot be created", () => {
    const backend = createWebGLBackend(kit(), {
      createRenderer: () => {
        throw new Error("no context");
      },
    });
    expect(backend).toBeNull();
  });
});
