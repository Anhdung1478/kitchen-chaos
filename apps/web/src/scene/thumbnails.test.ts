import { createRendererKit, type IconStage, type RendererKit } from "@kc/game-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createWebGLBackend,
  MAX_JOB_POLLS,
  MAX_LOSS_RETRIES,
  MAX_THUMBNAILS,
  renderSizeFor,
  scheduleIdle,
  ThumbnailService,
  type IconRenderer,
  type IdleBudget,
  type RenderJob,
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

/** A backend whose renders are staged: each job's image comes after `steps` polls. */
function stagedBackend(steps = 2) {
  const state = { started: [] as number[], polls: 0, lost: false, renders: 0 };
  const backend: ThumbnailBackend = {
    render() {
      state.renders += 1;
      return "data:sync";
    },
    start(_model, size): RenderJob {
      state.started.push(size);
      let left = steps;
      return {
        poll() {
          state.polls += 1;
          if (state.lost) return null;
          left -= 1;
          return left > 0 ? undefined : `data:${size}`;
        },
      };
    },
    contextLost: () => state.lost,
  };
  return { backend, state };
}

describe("preloading a match's icons", () => {
  it("queues every key at its render size, the larger icons first, and each once", () => {
    const { backend, state } = stagedBackend(1);
    const sched = manualScheduler();
    const svc = new ThumbnailService(backend, kit(), sched.schedule);
    svc.preload(["ingredient:rice:raw", "dish:fried-rice", "ingredient:egg:raw", "dish:banh-mi"]);
    svc.preload(["dish:fried-rice"]);
    for (let i = 0; i < 8; i += 1) sched.runOne();
    expect(state.started).toEqual([128, 128, 64, 64]);
    expect(svc.get("dish:banh-mi", 128)).toBe("data:128");
    expect(svc.get("ingredient:egg:raw", 64)).toBe("data:64");
    expect(sched.pending).toBe(0);
  });

  it("makes the context in a slice of its own while a match is on, before any model", () => {
    const { backend, state } = stagedBackend(1);
    const makeBackend = vi.fn(() => backend);
    const sched = manualScheduler();
    const svc = new ThumbnailService(makeBackend, kit, sched.schedule);
    svc.setBusy(true);
    svc.preload(["dish:banh-mi"]);
    sched.runOne();
    expect(makeBackend).toHaveBeenCalledTimes(1);
    expect(state.started).toEqual([]);
    sched.runOne();
    expect(state.started).toEqual([128]);
    svc.dispose();
  });

  it("keeps the backend for the whole match and releases it only after the match ends", () => {
    vi.useFakeTimers();
    const { backend } = stagedBackend(1);
    const disposed = vi.fn();
    backend.dispose = disposed;
    const sched = manualScheduler();
    const svc = new ThumbnailService(() => backend, kit, sched.schedule, { releaseAfterMs: 1000 });
    svc.setBusy(true);
    svc.preload(["dish:banh-mi"]);
    while (sched.pending > 0) sched.runOne();
    expect(svc.get("dish:banh-mi", 128)).toBe("data:128");
    vi.advanceTimersByTime(60_000);
    expect(disposed).not.toHaveBeenCalled();
    svc.setBusy(false);
    vi.advanceTimersByTime(999);
    expect(disposed).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(disposed).toHaveBeenCalledTimes(1);
  });
});

describe("staged renders", () => {
  it("polls one job per slice until its image is ready, and starts the next only then", () => {
    const { backend, state } = stagedBackend(3);
    const sched = manualScheduler();
    const svc = new ThumbnailService(backend, kit(), sched.schedule);
    svc.request("dish:banh-mi", 128);
    svc.request("dish:pho-bo", 128);
    sched.runOne();
    expect(state.started).toEqual([128]);
    sched.runOne();
    sched.runOne();
    expect(svc.get("dish:banh-mi", 128)).toBeNull();
    expect(state.started).toEqual([128]);
    sched.runOne();
    expect(svc.get("dish:banh-mi", 128)).toBe("data:128");
    expect(state.renders).toBe(0);
    while (sched.pending > 0) sched.runOne();
    expect(svc.get("dish:pho-bo", 128)).toBe("data:128");
  });

  it("respects the time budget between polls", () => {
    const { backend, state } = stagedBackend(2);
    const sched = manualScheduler();
    const svc = new ThumbnailService(backend, kit(), sched.schedule);
    svc.request("dish:banh-mi", 128);
    sched.runOne();
    sched.runOne({ timeRemaining: () => 1 });
    expect(state.polls).toBe(0);
    sched.runOne({ timeRemaining: () => 20 });
    expect(state.polls).toBe(1);
  });

  it("drops a job whose context was lost and retries the icon on a new backend", () => {
    const first = stagedBackend(2);
    const second = stagedBackend(1);
    const backends = [first.backend, second.backend];
    const sched = manualScheduler();
    const svc = new ThumbnailService(() => backends.shift() ?? null, kit, sched.schedule);
    svc.request("dish:banh-mi", 128);
    sched.runOne();
    first.state.lost = true;
    while (sched.pending > 0) sched.runOne();
    expect(second.state.started).toEqual([128]);
    expect(svc.get("dish:banh-mi", 128)).toBe("data:128");
  });
});

describe("createWebGLBackend staged renders", () => {
  function stagedSeams() {
    const log: string[] = [];
    const program = { ready: false };
    const fence = { signaled: false };
    const context = {
      isContextLost: () => false,
      fenceSync: () => {
        log.push("fenceSync");
        return { fence: true };
      },
      getSyncParameter: () => (fence.signaled ? 0x9119 : 0x9118),
      deleteSync: () => log.push("deleteSync"),
      flush: () => log.push("flush"),
    };
    const renderer: IconRenderer = {
      domElement: document.createElement("canvas"),
      toneMapping: 0,
      toneMappingExposure: 0,
      outputColorSpace: "",
      setPixelRatio: () => undefined,
      setClearColor: () => undefined,
      setSize: (w, h) => log.push(`size ${w}x${h}`),
      render: () => log.push("render"),
      getContext: () => context,
      dispose: () => undefined,
      forceContextLoss: () => undefined,
      compile: () => log.push("compile"),
      info: { programs: [{ isReady: () => program.ready }] },
      debug: { checkShaderErrors: !import.meta.env.DEV },
    };
    vi.spyOn(renderer.domElement, "toDataURL").mockImplementation(() => {
      log.push("toDataURL");
      return "data:image/png;base64,BBBB";
    });
    const stage = {
      scene: { background: "x" },
      camera: {},
      frame: () => log.push("frame"),
      dispose: () => undefined,
    } as unknown as IconStage;
    const backend = createWebGLBackend(kit(), {
      createRenderer: () => renderer,
      createStage: () => stage,
    });
    return { log, program, fence, renderer, backend };
  }

  it("compiles first, draws once the programs are ready, and reads the image once the draw's fence is signalled", () => {
    const s = stagedSeams();
    const job = s.backend?.start?.({} as never, 128);
    expect(s.log).toEqual(["size 128x128", "frame", "compile"]);
    expect(job?.poll()).toBeUndefined();
    expect(s.log).not.toContain("render");
    s.program.ready = true;
    expect(job?.poll()).toBeUndefined();
    expect(s.log.slice(3)).toEqual(["frame", "render", "fenceSync", "flush"]);
    expect(job?.poll()).toBeUndefined();
    expect(s.log).not.toContain("toDataURL");
    s.fence.signaled = true;
    expect(job?.poll()).toBe("data:image/png;base64,BBBB");
    expect(s.log.slice(-2)).toEqual(["deleteSync", "toDataURL"]);
  });

  it("resizes the canvas only when the size changes", () => {
    const s = stagedSeams();
    s.program.ready = true;
    s.fence.signaled = true;
    s.backend?.start?.({} as never, 128);
    s.backend?.start?.({} as never, 128);
    s.backend?.render({} as never, 64);
    expect(s.log.filter((l) => l.startsWith("size"))).toEqual(["size 128x128", "size 64x64"]);
  });

  it("stops waiting after MAX_JOB_POLLS rather than never finishing", () => {
    const s = stagedSeams();
    const job = s.backend?.start?.({} as never, 128);
    let result: string | null | undefined;
    for (let i = 0; i < MAX_JOB_POLLS * 2 + 2 && result === undefined; i += 1) result = job?.poll();
    expect(result).toBe("data:image/png;base64,BBBB");
  });

  it("reads shader logs only in development builds", () => {
    const s = stagedSeams();
    expect(s.renderer.debug?.checkShaderErrors).toBe(import.meta.env.DEV);
  });

  it("has no staged render without fences (WebGL 1)", () => {
    const s = stagedSeams();
    const backend = createWebGLBackend(kit(), {
      createRenderer: () => ({ ...s.renderer, getContext: () => ({ isContextLost: () => false }) }),
      createStage: () =>
        ({ scene: {}, camera: {}, frame: () => undefined, dispose: () => undefined }) as never,
    });
    expect(backend?.start).toBeUndefined();
  });
});
