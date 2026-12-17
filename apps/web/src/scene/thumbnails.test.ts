import { createRendererKit, type RendererKit } from "@kc/game-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createWebGLBackend, ThumbnailService, type ThumbnailBackend } from "./thumbnails";

function manualScheduler() {
  const queue: (() => void)[] = [];
  return {
    schedule: (cb: () => void) => void queue.push(cb),
    get pending() {
      return queue.length;
    },
    runOne: () => queue.shift()?.(),
  };
}

const kits: RendererKit[] = [];
function kit(): RendererKit {
  const k = createRendererKit({ quality: "low" });
  kits.push(k);
  return k;
}

afterEach(() => {
  vi.useRealTimers();
  while (kits.length) kits.pop()?.dispose();
});

describe("ThumbnailService", () => {
  it("renders a key once however often it is requested, one model per scheduled callback", () => {
    const backend: ThumbnailBackend = { render: vi.fn(() => "data:x") };
    const sched = manualScheduler();
    const svc = new ThumbnailService(backend, kit(), sched.schedule);
    const seen = vi.fn();
    svc.subscribe(seen);
    svc.request("dish:banh-mi", 64);
    svc.request("dish:banh-mi", 64);
    expect(svc.get("dish:banh-mi", 64)).toBeNull();
    expect(backend.render).not.toHaveBeenCalled();
    sched.runOne();
    expect(svc.get("dish:banh-mi", 64)).toBe("data:x");
    expect(backend.render).toHaveBeenCalledTimes(1);
    expect(seen).toHaveBeenCalledTimes(1);
    svc.request("dish:banh-mi", 64);
    expect(sched.pending).toBe(0);
    svc.dispose();
  });

  it("caches by key and size, and renders one model per callback", () => {
    const backend: ThumbnailBackend = { render: vi.fn(() => "data:x") };
    const sched = manualScheduler();
    const svc = new ThumbnailService(backend, kit(), sched.schedule);
    svc.request("dish:banh-mi", 64);
    svc.request("dish:banh-mi", 128);
    svc.request("chef:tomato", 64);
    sched.runOne();
    expect(backend.render).toHaveBeenCalledTimes(1);
    expect(sched.pending).toBe(1);
    sched.runOne();
    sched.runOne();
    expect(backend.render).toHaveBeenCalledTimes(3);
    expect(svc.get("dish:banh-mi", 128)).toBe("data:x");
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
      throw new Error("lost context");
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

  it("renders a malformed key with the registry's blockout instead of throwing", () => {
    const render = vi.fn(() => "data:y");
    const sched = manualScheduler();
    const svc = new ThumbnailService({ render }, kit(), sched.schedule);
    svc.request("nonsense", 32);
    sched.runOne();
    expect(render).toHaveBeenCalledTimes(1);
    svc.dispose();
  });

  it("creates the backend and kit lazily and releases them after being idle", () => {
    vi.useFakeTimers();
    const dispose = vi.fn();
    const makeBackend = vi.fn((): ThumbnailBackend => ({ render: () => "data:x", dispose }));
    const created: RendererKit[] = [];
    const makeKit = () => {
      const k = createRendererKit({ quality: "low" });
      created.push(k);
      return k;
    };
    const sched = manualScheduler();
    const svc = new ThumbnailService(makeBackend, makeKit, sched.schedule, {
      releaseAfterMs: 1000,
    });
    expect(makeBackend).not.toHaveBeenCalled();
    svc.request("dish:banh-mi", 64);
    sched.runOne();
    expect(makeBackend).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1001);
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(created[0]?.disposed).toBe(true);
    expect(svc.get("dish:banh-mi", 64)).toBe("data:x");
    svc.request("chef:tomato", 64);
    sched.runOne();
    expect(makeBackend).toHaveBeenCalledTimes(2);
    expect(created).toHaveLength(2);
    svc.dispose();
    expect(created[1]?.disposed).toBe(true);
  });

  it("gives up for good when a lazy backend is unavailable", () => {
    const sched = manualScheduler();
    const svc = new ThumbnailService(
      () => null,
      () => kit(),
      sched.schedule,
    );
    svc.request("dish:banh-mi", 64);
    sched.runOne();
    svc.request("dish:pho-bo", 64);
    expect(sched.pending).toBe(0);
    expect(svc.get("dish:pho-bo", 64)).toBeNull();
    svc.dispose();
  });
});

describe("createWebGLBackend", () => {
  it("is null where WebGL is unavailable (jsdom)", () => {
    expect(createWebGLBackend(kit())).toBeNull();
  });
});
