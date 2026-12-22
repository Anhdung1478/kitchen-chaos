import { createRendererKit, type IconStage, type RendererKit } from "@kc/game-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createWebGLBackend,
  FrameWatch,
  idleNeeded,
  MAX_ENCODE_POLLS,
  MAX_JOB_POLLS,
  MAX_LOSS_RETRIES,
  MAX_RETRIES,
  MAX_THUMBNAILS,
  renderSizeFor,
  RETRY_AFTER_MS,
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
  vi.unstubAllGlobals();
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

  it("keeps the fallback when a render fails or throws, and does not retry at once", () => {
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

describe("a failed drawing", () => {
  /** Drawings answer `outcomes` in turn, then an image. */
  function failing(outcomes: (string | null | "throw")[], extra: Partial<ThumbnailBackend> = {}) {
    vi.useFakeTimers();
    const render = vi.fn(() => {
      const next = outcomes.length === 0 ? "data:x" : outcomes.shift();
      if (next === "throw") throw new Error("bad draw");
      return next ?? null;
    });
    const make = vi.fn((): ThumbnailBackend | null => ({ render, ...extra }));
    const sched = manualScheduler();
    const svc = new ThumbnailService(make, () => kit(), sched.schedule);
    const drain = () => {
      while (sched.pending > 0) sched.runOne();
    };
    return { render, make, svc, sched, drain };
  }

  it.each([[null], ["throw" as const]])("is tried again later (%s)", (outcome) => {
    const { svc, sched, drain } = failing([outcome]);
    svc.request("dish:banh-mi", 128);
    svc.request("dish:pho-bo", 128);
    drain();
    expect(svc.get("dish:banh-mi", 128)).toBeNull();
    expect(svc.get("dish:pho-bo", 128)).toBe("data:x");
    vi.advanceTimersByTime(RETRY_AFTER_MS - 1);
    expect(sched.pending).toBe(0);
    vi.advanceTimersByTime(1);
    drain();
    expect(svc.get("dish:banh-mi", 128)).toBe("data:x");
    svc.dispose();
  });

  it("is given up after MAX_RETRIES", () => {
    const { svc, render, drain } = failing(Array.from({ length: 20 }, () => null));
    svc.request("dish:banh-mi", 128);
    for (let i = 0; i < 10; i += 1) {
      drain();
      vi.advanceTimersByTime(RETRY_AFTER_MS);
    }
    expect(render).toHaveBeenCalledTimes(1 + MAX_RETRIES);
    expect(svc.get("dish:banh-mi", 128)).toBeNull();
    svc.dispose();
  });

  it("is tried again within a match, on the same context", () => {
    const outcomes: (string | null)[] = [null, "data:x"];
    const { svc, make, drain } = failing([], {
      start: () => ({ poll: () => outcomes.shift() ?? null }),
    });
    svc.setBusy(true);
    svc.request("dish:banh-mi", 128);
    drain();
    svc.setPlaying(true);
    vi.advanceTimersByTime(RETRY_AFTER_MS);
    drain();
    expect(svc.get("dish:banh-mi", 128)).toBe("data:x");
    expect(make).toHaveBeenCalledTimes(1);
    svc.dispose();
  });

  it("gets a new context when a program failed to link, and in a match waits for its end", () => {
    const { svc, make, render, drain } = failing([null], { broken: () => true });
    svc.setBusy(true);
    svc.request("dish:banh-mi", 128);
    drain();
    vi.advanceTimersByTime(RETRY_AFTER_MS * 2);
    drain();
    expect(render).toHaveBeenCalledTimes(1);
    svc.setBusy(false);
    drain();
    expect(make).toHaveBeenCalledTimes(2);
    expect(svc.get("dish:banh-mi", 128)).toBe("data:x");
    svc.dispose();
  });

  it("waits, with every icon asked for meanwhile, when the context could not be made", () => {
    const { svc, make, drain } = failing([]);
    make.mockReturnValueOnce(null);
    svc.request("dish:banh-mi", 128);
    drain();
    svc.request("dish:pho-bo", 128);
    drain();
    expect(make).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(RETRY_AFTER_MS);
    drain();
    expect(svc.get("dish:banh-mi", 128)).toBe("data:x");
    expect(svc.get("dish:pho-bo", 128)).toBe("data:x");
    svc.dispose();
  });

  it("stops asking for a context after MAX_RETRIES", () => {
    const { svc, make, drain } = failing([]);
    make.mockReturnValue(null);
    svc.request("dish:banh-mi", 128);
    for (let i = 0; i < 10; i += 1) {
      drain();
      vi.advanceTimersByTime(RETRY_AFTER_MS);
    }
    expect(make).toHaveBeenCalledTimes(1 + MAX_RETRIES);
    svc.dispose();
  });

  it("is not tried again after dispose", () => {
    const { svc, render, sched, drain } = failing([null]);
    svc.request("dish:banh-mi", 128);
    drain();
    svc.dispose();
    vi.advanceTimersByTime(RETRY_AFTER_MS);
    expect(sched.pending).toBe(0);
    expect(render).toHaveBeenCalledTimes(1);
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

describe("time budget and the frame rate", () => {
  /** Runs the queue in play on idle callbacks of `idleMs` in frames of `frameMs`; the number used. */
  function drain(idleMs: number, frameMs: number | undefined, limit = 200) {
    const backend: ThumbnailBackend = {
      render: () => "data:sync",
      start: () => {
        let left = 3;
        return { poll: () => ((left -= 1) > 0 ? undefined : "data:x") };
      },
    };
    const sched = manualScheduler();
    const svc = new ThumbnailService(backend, kit(), sched.schedule);
    svc.setBusy(true);
    svc.setPlaying(true);
    svc.preload(["dish:banh-mi", "dish:pho-bo", "ingredient:rice:raw"]);
    let used = 0;
    while (sched.pending > 0 && used < limit) {
      sched.runOne({ timeRemaining: () => idleMs, didTimeout: false, frameMs });
      used += 1;
    }
    const drawn = [
      svc.get("dish:banh-mi", 128),
      svc.get("dish:pho-bo", 128),
      svc.get("ingredient:rice:raw", 64),
    ].filter((url) => url !== null).length;
    svc.dispose();
    return { used, drawn };
  }

  it("draws every icon in play on a fast display, whose idle time never reaches 8 ms", () => {
    expect(drain(5.1, 6.06).drawn).toBe(3); // 165 Hz, as measured
    expect(drain(6, 8.33).drawn).toBe(3); // 120 Hz
    expect(drain(2, 2.78).drawn).toBe(3); // 360 Hz
    expect(drain(5.1, 6.06).used).toBe(12); // still one step per slice: a start and three polls each
  });

  it("keeps waiting on a machine that is slow for its display, and where the frame rate is unknown", () => {
    expect(drain(5.1, 16.67).drawn).toBe(0); // 60 Hz with a third of the frame left
    expect(drain(5.1, 25).drawn).toBe(0); // a fast display that only gets 40 frames a second
    expect(drain(0.5, 6.06).drawn).toBe(0); // a fast display with nothing left of the frame
    expect(drain(5.1, undefined).drawn).toBe(0);
  });

  it("asks for as much idle time as keeps the frame and the slice within a 60 Hz frame", () => {
    expect(idleNeeded(undefined)).toBe(8);
    expect(idleNeeded(33)).toBe(8);
    expect(idleNeeded(1000 / 60)).toBe(8);
    expect(idleNeeded(1000 / 75)).toBeCloseTo(4.67, 2);
    expect(idleNeeded(1000 / 165)).toBe(1);
  });

  it("takes the frame time from the slowest of the last frames, and afresh after a gap", () => {
    let frame: FrameRequestCallback = () => undefined;
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => ((frame = cb), 1));
    const watch = new FrameWatch();
    let now = 1000;
    const frames = (...gaps: number[]) => {
      for (const gap of gaps) {
        watch.watch();
        frame((now += gap));
      }
    };
    frames(6, 6, 6, 6);
    expect(watch.frameMs).toBeUndefined(); // the first only starts the clock
    frames(6);
    expect(watch.frameMs).toBeCloseTo(6);
    frames(20);
    expect(watch.frameMs).toBeCloseTo(20);
    frames(6, 6, 6, 6);
    expect(watch.frameMs).toBeCloseTo(6);
    frames(5000);
    expect(watch.frameMs).toBeUndefined();
  });

  it("the real scheduler hands the frame time to the service with the idle time", () => {
    let frame: FrameRequestCallback = () => undefined;
    let idle: IdleRequestCallback = () => undefined;
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => ((frame = cb), 1));
    vi.stubGlobal("requestIdleCallback", (cb: IdleRequestCallback) => ((idle = cb), 1));
    const seen: (IdleBudget | undefined)[] = [];
    for (let i = 0; i < 6; i += 1) {
      scheduleIdle((budget) => seen.push(budget), { force: false });
      frame(50_000 + i * 6);
      idle({ timeRemaining: () => 5, didTimeout: false });
    }
    expect(seen.at(-1)?.frameMs).toBeCloseTo(6);
    expect(seen.at(-1)?.timeRemaining()).toBe(5);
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
    expect(scheduleIdle(cb, { force: false, timer: false })).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(cb).not.toHaveBeenCalled();
    expect(scheduleIdle(cb, { force: true })).toBe(true);
    vi.advanceTimersByTime(10);
    expect(cb).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60);
    expect(cb).toHaveBeenCalledTimes(1);
    // A match's staged work: about a frame apart.
    expect(scheduleIdle(cb, { force: false, timer: true })).toBe(true);
    vi.advanceTimersByTime(17);
    expect(cb).toHaveBeenCalledTimes(2);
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

  it("frees the kit, and makes no context for the next icon, when a lazy backend is unavailable", () => {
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
    const program = { ready: false, linked: true };
    const fence = { signaled: false };
    const context = {
      isContextLost: () => false,
      getProgramParameter: () => program.linked,
      getProgramInfoLog: () => "link error",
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
      info: {
        programs: [
          { isReady: () => program.ready, program: "p", name: "", type: "MeshStandardMaterial" },
        ],
      },
      debug: { checkShaderErrors: !import.meta.env.DEV },
    };
    vi.spyOn(renderer.domElement, "toDataURL").mockImplementation(() => {
      log.push("toDataURL");
      return "data:image/png;base64,SYNC";
    });
    vi.spyOn(renderer.domElement, "toBlob").mockImplementation((done) => {
      log.push("toBlob");
      done(new Blob(["x"], { type: "image/png" }));
    });
    // The encoded image arrives in the reader's callback (synchronously here).
    vi.stubGlobal(
      "FileReader",
      class {
        result: string | null = null;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        readAsDataURL(): void {
          this.result = "data:image/png;base64,BBBB";
          this.onload?.();
        }
      },
    );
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

  it("compiles first, draws once the programs are ready, and encodes the image asynchronously once the draw's fence is signalled", () => {
    const s = stagedSeams();
    const job = s.backend?.start?.({} as never, 128);
    expect(s.log).toEqual(["size 128x128", "frame", "compile"]);
    expect(job?.poll()).toBeUndefined();
    expect(s.log).not.toContain("render");
    s.program.ready = true;
    expect(job?.poll()).toBeUndefined();
    expect(s.log.slice(3)).toEqual(["frame", "render", "fenceSync", "flush"]);
    expect(job?.poll()).toBeUndefined();
    expect(s.log).not.toContain("toBlob");
    s.fence.signaled = true;
    expect(job?.poll()).toBe("data:image/png;base64,BBBB");
    expect(s.log.slice(-2)).toEqual(["deleteSync", "toBlob"]);
    // Never a synchronous read of the WebGL canvas: it would wait for the whole GPU process.
    expect(s.log).not.toContain("toDataURL");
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

  it.each([
    ["production", false],
    ["development", true],
    ["test", true],
  ] as const)("lets three read shader logs in a %s build: %s", (mode, on) => {
    vi.stubEnv("MODE", mode);
    try {
      expect(stagedSeams().renderer.debug?.checkShaderErrors).toBe(on);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("keeps the shader logs on for the one-shot render (no fences), which waits for the GPU anyway", () => {
    vi.stubEnv("MODE", "production");
    try {
      const s = stagedSeams();
      const renderer = { ...s.renderer, getContext: () => ({ isContextLost: () => false }) };
      createWebGLBackend(kit(), {
        createRenderer: () => renderer,
        createStage: () =>
          ({ scene: {}, camera: {}, frame: () => undefined, dispose: () => undefined }) as never,
      });
      expect(renderer.debug?.checkShaderErrors).toBe(true);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("keeps the fallback, and says so on the console, when an icon program fails to link", () => {
    vi.stubEnv("MODE", "production");
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const s = stagedSeams();
      s.program.ready = true;
      s.program.linked = false;
      const job = s.backend?.start?.({} as never, 128);
      expect(job?.poll()).toBeNull();
      expect(s.log).not.toContain("render");
      expect(error).toHaveBeenCalledTimes(1);
      expect(String(error.mock.calls[0]?.[0])).toContain("MeshStandardMaterial");
      expect(s.backend?.broken?.()).toBe(true);
      // Reported once: a later icon, with programs of its own that linked, is drawn.
      s.program.linked = true;
      (s.renderer.info?.programs as unknown as object[]).push({
        isReady: () => true,
        program: "q",
        name: "",
        type: "MeshBasicMaterial",
      } as never);
      s.fence.signaled = true;
      const next = s.backend?.start?.({} as never, 128);
      expect(next?.poll()).toBeUndefined();
      expect(s.log).toContain("render");
      expect(next?.poll()).toBe("data:image/png;base64,BBBB");
      expect(error).toHaveBeenCalledTimes(1);
    } finally {
      error.mockRestore();
      vi.unstubAllEnvs();
    }
  });

  it("never stops waiting while it may not force its finish (in play)", () => {
    const s = stagedSeams();
    const job = s.backend?.start?.({} as never, 128);
    for (let i = 0; i < MAX_JOB_POLLS * 3; i += 1) expect(job?.poll(false)).toBeUndefined();
    expect(s.log).not.toContain("render");
    s.program.ready = true;
    expect(job?.poll(false)).toBeUndefined();
    for (let i = 0; i < MAX_JOB_POLLS * 3; i += 1) expect(job?.poll(false)).toBeUndefined();
    expect(s.log).not.toContain("toBlob");
    s.fence.signaled = true;
    expect(job?.poll(false)).toBe("data:image/png;base64,BBBB");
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

describe("the countdown and play rules", () => {
  /** A staged backend that records whether each poll may force its finish. */
  function recordingBackend(steps = 2) {
    const state = { started: [] as string[], mayForce: [] as (boolean | undefined)[] };
    const backend: ThumbnailBackend = {
      render: () => "data:sync",
      start(_model, size): RenderJob {
        state.started.push(String(size));
        let left = steps;
        return {
          poll(mayForce) {
            state.mayForce.push(mayForce);
            left -= 1;
            return left > 0 ? undefined : `data:${size}`;
          },
        };
      },
    };
    return { backend, state };
  }

  it("without requestIdleCallback, preloads during the countdown in timer slices and finishes before play", () => {
    vi.useFakeTimers();
    vi.stubGlobal("requestIdleCallback", undefined);
    try {
      const { backend } = recordingBackend(3);
      const makeBackend = vi.fn(() => backend);
      const svc = new ThumbnailService(makeBackend, kit, scheduleIdle);
      svc.setBusy(true);
      svc.preload(["dish:banh-mi", "ingredient:egg:raw", "ingredient:rice:raw"]);
      vi.advanceTimersByTime(3000);
      expect(makeBackend).toHaveBeenCalledTimes(1);
      expect(svc.get("dish:banh-mi", 128)).toBe("data:128");
      expect(svc.get("ingredient:rice:raw", 64)).toBe("data:64");
      svc.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("without requestIdleCallback, schedules nothing in play and resumes when play ends", () => {
    vi.useFakeTimers();
    vi.stubGlobal("requestIdleCallback", undefined);
    try {
      const { backend, state } = recordingBackend(2);
      const svc = new ThumbnailService(() => backend, kit, scheduleIdle);
      svc.setBusy(true);
      svc.setPlaying(true);
      svc.request("dish:banh-mi", 128);
      vi.advanceTimersByTime(5000);
      expect(state.started).toEqual([]);
      expect(vi.getTimerCount()).toBe(0);
      svc.setPlaying(false);
      svc.setBusy(false);
      vi.advanceTimersByTime(5000);
      expect(svc.get("dish:banh-mi", 128)).toBe("data:128");
      svc.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("a slow compile holds the icons until play has started: made at entry, they are drawn in play, staged", () => {
    vi.useFakeTimers();
    const { backend, state } = recordingBackend(3);
    const makeBackend = vi.fn(() => backend);
    const svc = new ThumbnailService(makeBackend, kit, scheduleIdle);
    // Match entry (GameScreen): busy, the context made, the preload queued; then the canvas holds.
    svc.setBusy(true);
    svc.prepare();
    expect(makeBackend).toHaveBeenCalledTimes(1);
    svc.setHeld(true);
    svc.preload(["dish:banh-mi", "ingredient:rice:raw"]);
    vi.advanceTimersByTime(3000);
    expect(state.started).toEqual([]);
    // Play starts before the scene has settled; it settles later.
    svc.setPlaying(true);
    svc.prepare();
    vi.advanceTimersByTime(500);
    expect(state.started).toEqual([]);
    svc.setHeld(false);
    vi.advanceTimersByTime(3000);
    expect(svc.get("dish:banh-mi", 128)).toBe("data:128");
    expect(svc.get("ingredient:rice:raw", 64)).toBe("data:64");
    expect(makeBackend).toHaveBeenCalledTimes(1);
    expect(state.mayForce.every((f) => f === false)).toBe(true);
    svc.dispose();
  });

  it("a page entering a match already in play (a reload) makes its context once, at entry, and draws staged", () => {
    vi.useFakeTimers();
    const { backend, state } = recordingBackend(3);
    const makeBackend = vi.fn(() => backend);
    const svc = new ThumbnailService(makeBackend, kit, scheduleIdle);
    // GameScreen's effects on entry: busy, playing, then prepare and the preload.
    svc.setBusy(true);
    svc.setPlaying(true);
    svc.prepare();
    expect(makeBackend).toHaveBeenCalledTimes(1);
    svc.preload(["dish:banh-mi", "ingredient:rice:raw"]);
    vi.advanceTimersByTime(3000);
    expect(svc.get("dish:banh-mi", 128)).toBe("data:128");
    expect(svc.get("ingredient:rice:raw", 64)).toBe("data:64");
    expect(state.mayForce.length).toBeGreaterThan(0);
    expect(state.mayForce.every((f) => f === false)).toBe(true);
    // A second call in that play makes none, even with the context gone.
    svc.prepare();
    (svc as unknown as { release(): void }).release();
    svc.prepare();
    svc.request("dish:pho-bo", 128);
    vi.advanceTimersByTime(3000);
    expect(makeBackend).toHaveBeenCalledTimes(1);
    expect(svc.get("dish:pho-bo", 128)).toBeNull();
    svc.dispose();
  });

  it("the countdown path is unchanged: one context at entry, none again in play", () => {
    const makeBackend = vi.fn(() => recordingBackend().backend);
    const svc = new ThumbnailService(makeBackend, kit, () => true);
    svc.setBusy(true);
    svc.prepare();
    svc.setPlaying(true);
    svc.prepare();
    expect(makeBackend).toHaveBeenCalledTimes(1);
    svc.dispose();
  });

  it("frees a context prepared outside a match after the idle delay", () => {
    vi.useFakeTimers();
    const dispose = vi.fn();
    const svc = new ThumbnailService(
      () => ({ ...recordingBackend().backend, dispose }),
      kit,
      () => true,
      { releaseAfterMs: 1000 },
    );
    svc.prepare();
    vi.advanceTimersByTime(1500);
    expect(dispose).toHaveBeenCalledTimes(1);
    svc.dispose();
  });

  it("without requestIdleCallback, keeps a staged render going in play on the existing backend", () => {
    vi.useFakeTimers();
    vi.stubGlobal("requestIdleCallback", undefined);
    try {
      const { backend, state } = recordingBackend(4);
      const svc = new ThumbnailService(backend, kit(), scheduleIdle);
      svc.setBusy(true);
      svc.request("dish:banh-mi", 128);
      vi.advanceTimersByTime(20);
      expect(state.started).toEqual(["128"]);
      svc.setPlaying(true);
      svc.request("dish:pho-bo", 128);
      vi.advanceTimersByTime(1000);
      expect(svc.get("dish:banh-mi", 128)).toBe("data:128");
      expect(svc.get("dish:pho-bo", 128)).toBe("data:128");
      expect(state.mayForce.slice(1).every((f) => f === false)).toBe(true);
      svc.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("makes no context in play (a rejoin after a reload keeps the dots until the match ends)", () => {
    const { backend } = recordingBackend(1);
    const makeBackend = vi.fn(() => backend);
    const sched = manualScheduler();
    const svc = new ThumbnailService(makeBackend, kit, sched.schedule);
    svc.setBusy(true);
    svc.setPlaying(true);
    svc.preload(["dish:banh-mi"]);
    while (sched.pending > 0) sched.runOne();
    expect(makeBackend).not.toHaveBeenCalled();
    expect(svc.get("dish:banh-mi", 128)).toBeNull();
    svc.setPlaying(false);
    svc.setBusy(false);
    while (sched.pending > 0) sched.runOne();
    expect(svc.get("dish:banh-mi", 128)).toBe("data:128");
    svc.dispose();
  });

  it("does no one-shot render in play", () => {
    const { backend, state } = fakeBackend();
    const sched = manualScheduler();
    const svc = new ThumbnailService(backend, kit(), sched.schedule);
    svc.setBusy(true);
    svc.setPlaying(true);
    svc.request("dish:banh-mi", 128);
    while (sched.pending > 0) sched.runOne();
    expect(state.renders).toBe(0);
    svc.setPlaying(false);
    while (sched.pending > 0) sched.runOne();
    expect(state.renders).toBe(1);
    svc.dispose();
  });

  it("in play, a staged render in flight keeps polling without forcing, and new ones start on the existing backend", () => {
    const { backend, state } = recordingBackend(3);
    const sched = manualScheduler();
    const svc = new ThumbnailService(backend, kit(), sched.schedule);
    svc.setBusy(true);
    svc.request("dish:banh-mi", 128);
    sched.runOne();
    sched.runOne();
    expect(state.mayForce).toEqual([true]);
    svc.setPlaying(true);
    svc.request("dish:pho-bo", 128);
    while (sched.pending > 0) sched.runOne();
    expect(state.mayForce.slice(1).every((f) => f === false)).toBe(true);
    expect(svc.get("dish:banh-mi", 128)).toBe("data:128");
    expect(svc.get("dish:pho-bo", 128)).toBe("data:128");
    svc.dispose();
  });
});

describe("while the match scene compiles", () => {
  it("does nothing while held, not even a staged render in flight, and resumes when released", () => {
    const { backend, state } = stagedBackend(2);
    const sched = manualScheduler();
    const svc = new ThumbnailService(backend, kit(), sched.schedule);
    svc.request("dish:banh-mi", 128);
    sched.runOne();
    expect(state.started).toEqual([128]);
    svc.setHeld(true);
    while (sched.pending > 0) sched.runOne();
    svc.request("dish:pho-bo", 128);
    expect(sched.pending).toBe(0);
    expect(state.polls).toBe(0);
    svc.setHeld(false);
    while (sched.pending > 0) sched.runOne();
    expect(svc.get("dish:banh-mi", 128)).toBe("data:128");
    expect(svc.get("dish:pho-bo", 128)).toBe("data:128");
    svc.dispose();
  });
});

describe("asynchronous encoding", () => {
  it("waits for the encoded image, and keeps the fallback when encoding fails", () => {
    const pending: ((blob: Blob | null) => void)[] = [];
    const context = {
      isContextLost: () => false,
      fenceSync: () => ({}),
      getSyncParameter: () => 0x9119,
      deleteSync: () => undefined,
      flush: () => undefined,
    };
    const renderer: IconRenderer = {
      domElement: document.createElement("canvas"),
      toneMapping: 0,
      toneMappingExposure: 0,
      outputColorSpace: "",
      setPixelRatio: () => undefined,
      setClearColor: () => undefined,
      setSize: () => undefined,
      render: () => undefined,
      getContext: () => context,
      dispose: () => undefined,
      forceContextLoss: () => undefined,
      compile: () => undefined,
      info: { programs: [] },
    };
    vi.spyOn(renderer.domElement, "toBlob").mockImplementation((done) => {
      pending.push(done);
    });
    const backend = createWebGLBackend(kit(), {
      createRenderer: () => renderer,
      createStage: () =>
        ({ scene: {}, camera: {}, frame: () => undefined, dispose: () => undefined }) as never,
    });
    const job = backend?.start?.({} as never, 128);
    expect(job?.poll()).toBeUndefined();
    expect(job?.poll()).toBeUndefined();
    expect(pending).toHaveLength(1);
    for (let i = 0; i < MAX_JOB_POLLS * 2; i += 1) expect(job?.poll(false)).toBeUndefined();
    pending[0]?.(null);
    expect(job?.poll()).toBeNull();
  });

  it("gives up on an encoding that never reports back, in play too (the dot stays)", () => {
    const context = {
      isContextLost: () => false,
      fenceSync: () => ({}),
      getSyncParameter: () => 0x9119,
      deleteSync: () => undefined,
      flush: () => undefined,
    };
    const renderer = {
      domElement: document.createElement("canvas"),
      toneMapping: 0,
      toneMappingExposure: 0,
      outputColorSpace: "",
      setPixelRatio: () => undefined,
      setClearColor: () => undefined,
      setSize: () => undefined,
      render: () => undefined,
      getContext: () => context,
      dispose: () => undefined,
      forceContextLoss: () => undefined,
      compile: () => undefined,
      info: { programs: [] },
    } satisfies IconRenderer;
    vi.spyOn(renderer.domElement, "toBlob").mockImplementation(() => undefined);
    const backend = createWebGLBackend(kit(), {
      createRenderer: () => renderer,
      createStage: () =>
        ({ scene: {}, camera: {}, frame: () => undefined, dispose: () => undefined }) as never,
    });
    const job = backend?.start?.({} as never, 128);
    let result: string | null | undefined;
    let polls = 0;
    for (; polls < MAX_ENCODE_POLLS * 2 && result === undefined; polls += 1) {
      result = job?.poll(false);
    }
    expect(result).toBeNull();
    expect(polls).toBeGreaterThan(MAX_ENCODE_POLLS);
  });
});
