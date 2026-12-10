import { describe, expect, it, vi } from "vitest";
import { attachVisibilityHandling, type VisibilityTarget } from "./visibility";
import type { EngineState } from "./types";

function fakeTarget() {
  const listeners = new Set<() => void>();
  const target = {
    visibilityState: "visible",
    addEventListener: (_t: "visibilitychange", l: () => void) => void listeners.add(l),
    removeEventListener: (_t: "visibilitychange", l: () => void) => void listeners.delete(l),
  } satisfies VisibilityTarget & { visibilityState: string };
  const fire = (state: string) => {
    target.visibilityState = state;
    for (const l of [...listeners]) l();
  };
  return { target, listeners, fire };
}

function fakeEngine(state: EngineState = "running") {
  const engine = {
    state,
    suspend: vi.fn(async () => {
      engine.state = "suspended";
    }),
    resume: vi.fn(async () => {
      engine.state = "running";
    }),
  };
  return engine;
}

describe("attachVisibilityHandling", () => {
  it("suspends when hidden and resumes when visible", () => {
    const { target, fire } = fakeTarget();
    const engine = fakeEngine();
    attachVisibilityHandling(target, engine);
    fire("hidden");
    expect(engine.suspend).toHaveBeenCalledTimes(1);
    expect(engine.resume).not.toHaveBeenCalled();
    fire("visible");
    expect(engine.resume).toHaveBeenCalledTimes(1);
  });

  it("does nothing for a locked engine", () => {
    const { target, fire } = fakeTarget();
    const engine = fakeEngine("locked");
    attachVisibilityHandling(target, engine);
    fire("hidden");
    fire("visible");
    expect(engine.suspend).not.toHaveBeenCalled();
    expect(engine.resume).not.toHaveBeenCalled();
  });

  it("does not resume an engine that was not playing before it was hidden", () => {
    const { target, fire } = fakeTarget();
    const engine = fakeEngine("suspended");
    attachVisibilityHandling(target, engine);
    fire("hidden");
    fire("visible");
    expect(engine.suspend).not.toHaveBeenCalled();
    expect(engine.resume).not.toHaveBeenCalled();
  });

  it("a visible event without a prior hide does not resume", () => {
    const { target, fire } = fakeTarget();
    const engine = fakeEngine();
    attachVisibilityHandling(target, engine);
    fire("visible");
    expect(engine.resume).not.toHaveBeenCalled();
  });

  it("resumes only once per hide", () => {
    const { target, fire } = fakeTarget();
    const engine = fakeEngine();
    attachVisibilityHandling(target, engine);
    fire("hidden");
    fire("visible");
    fire("visible");
    expect(engine.resume).toHaveBeenCalledTimes(1);
  });

  it("detach removes the same listener; later events do nothing", () => {
    const { target, listeners, fire } = fakeTarget();
    const engine = fakeEngine();
    const detach = attachVisibilityHandling(target, engine);
    expect(listeners.size).toBe(1);
    detach();
    expect(listeners.size).toBe(0);
    fire("hidden");
    expect(engine.suspend).not.toHaveBeenCalled();
  });

  it("attaching twice adds one listener and one effect", () => {
    const { target, listeners, fire } = fakeTarget();
    const engine = fakeEngine();
    const first = attachVisibilityHandling(target, engine);
    const second = attachVisibilityHandling(target, engine);
    expect(listeners.size).toBe(1);
    fire("hidden");
    expect(engine.suspend).toHaveBeenCalledTimes(1);
    second();
    expect(listeners.size).toBe(0);
    first();
    expect(attachVisibilityHandling(target, engine)).toBeTypeOf("function");
    expect(listeners.size).toBe(1);
  });

  it("never throws when the context is closed (sync throw or rejection)", async () => {
    const { target, fire } = fakeTarget();
    const engine = fakeEngine();
    engine.suspend.mockRejectedValue(new Error("closed"));
    engine.resume.mockImplementation(() => {
      throw new Error("closed");
    });
    attachVisibilityHandling(target, engine);
    expect(() => fire("hidden")).not.toThrow();
    expect(() => fire("visible")).not.toThrow();
    await Promise.resolve();
  });
});
