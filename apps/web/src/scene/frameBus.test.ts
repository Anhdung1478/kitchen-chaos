import { describe, expect, it, vi } from "vitest";
import type { RenderFrame } from "../game/runtime";
import { clearFrame, latestFrame, publishFrame, subscribeFrame } from "./frameBus";

function frame(serverTick: number): RenderFrame {
  return { nowMs: 0, serverTick, renderTick: serverTick, chefs: [], flying: new Map() };
}

describe("frameBus", () => {
  it("hands a published frame to every subscriber and keeps it as the latest", () => {
    const a = vi.fn();
    const b = vi.fn();
    const offA = subscribeFrame(a);
    const offB = subscribeFrame(b);
    const f = frame(7);
    publishFrame(f);
    expect(a).toHaveBeenCalledWith(f);
    expect(b).toHaveBeenCalledWith(f);
    expect(latestFrame()).toBe(f);
    offA();
    offB();
  });

  it("stops calling a subscriber once it unsubscribed", () => {
    const a = vi.fn();
    const b = vi.fn();
    const offA = subscribeFrame(a);
    const offB = subscribeFrame(b);
    offA();
    publishFrame(frame(8));
    expect(a).not.toHaveBeenCalled();
    expect(b).toHaveBeenCalledTimes(1);
    offB();
  });

  it("forgets the latest frame when cleared", () => {
    publishFrame(frame(9));
    clearFrame();
    expect(latestFrame()).toBeNull();
  });

  it("keeps the fan-out going when a subscriber throws, and logs that subscriber once", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const bad = vi.fn(() => {
      throw new Error("layer broke");
    });
    const good = vi.fn();
    const offBad = subscribeFrame(bad);
    const offGood = subscribeFrame(good);
    const f = frame(10);
    expect(() => publishFrame(f)).not.toThrow();
    publishFrame(frame(11));
    expect(bad).toHaveBeenCalledTimes(2);
    expect(good).toHaveBeenCalledTimes(2);
    expect(latestFrame()?.serverTick).toBe(11);
    expect(error).toHaveBeenCalledTimes(1);
    offBad();
    offGood();
  });
});
