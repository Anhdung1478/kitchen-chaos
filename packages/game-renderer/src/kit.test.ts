import { hostConsole } from "./host-console";
import { describe, expect, it, vi } from "vitest";
import { ALL_MODEL_KEYS } from "./keys";
import { BUILTIN_REGISTRARS } from "./builtins";
import { createRendererKit } from "./kit";

describe("createRendererKit", () => {
  it("resolves every key and creates a blockout for each", () => {
    const kit = createRendererKit();
    for (const key of ALL_MODEL_KEYS) {
      expect(kit.registry.resolve(key), key).not.toBeNull();
      expect(() => kit.registry.createSync(key), key).not.toThrow();
      if (BUILTIN_REGISTRARS.length === 0) expect(kit.registry.isBlockout(key), key).toBe(true);
    }
    kit.dispose();
  });

  it("never throws for a key without a look and falls back to a blockout", () => {
    const kit = createRendererKit();
    const warn = vi.spyOn(hostConsole, "warn").mockImplementation(() => undefined);
    try {
      expect(() => kit.registry.createSync("ingredient:pork:burnt:grill")).not.toThrow();
      expect(() => kit.registry.createSync("what:ever")).not.toThrow();
    } finally {
      warn.mockRestore();
      kit.dispose();
    }
  });

  it("advances time by update", () => {
    const kit = createRendererKit();
    kit.update(0.5, null);
    kit.update(0.5, null);
    expect(kit.time.value).toBe(1);
    expect(kit.time).toBe(kit.materials.time);
    kit.dispose();
  });

  it("updates and disposes owned resources once", () => {
    const kit = createRendererKit();
    const update = vi.fn();
    const dispose = vi.fn();
    kit.own({ update, dispose });
    kit.update(0.25, null);
    expect(update).toHaveBeenCalledWith(0.25, null);
    kit.dispose();
    kit.dispose();
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(kit.disposed).toBe(true);
    expect(() => kit.own({ dispose })).toThrow();
  });

  it("stops updating a resource once its un-track function ran", () => {
    const kit = createRendererKit();
    const update = vi.fn();
    const untrack = kit.own({ update, dispose: () => undefined });
    untrack();
    kit.update(1, null);
    expect(update).not.toHaveBeenCalled();
    kit.dispose();
  });

  it("updates safely while resources remove themselves and others during the walk", () => {
    const kit = createRendererKit();
    const calls: string[] = [];
    const untrack: (() => void)[] = [];
    untrack.push(
      kit.own({
        update: () => {
          calls.push("a");
          untrack[0]?.(); // removes itself
          untrack[1]?.(); // and the next one, which still runs this frame
        },
        dispose: () => undefined,
      }),
    );
    untrack.push(kit.own({ update: () => calls.push("b"), dispose: () => undefined }));
    kit.own({ update: () => calls.push("c"), dispose: () => undefined });
    kit.update(1 / 60, null);
    expect(calls).toEqual(["a", "b", "c"]);
    calls.length = 0;
    kit.update(1 / 60, null);
    expect(calls).toEqual(["c"]);
    kit.dispose();
  });

  it("walks its resources on update without copying or iterating the list", () => {
    const kit = createRendererKit();
    let updates = 0;
    for (let i = 0; i < 5; i += 1)
      kit.own({ update: () => (updates += 1), dispose: () => undefined });
    // A spread or for-of over the list would go through the array iterator.
    const iterator = Array.prototype[Symbol.iterator];
    let iterations = 0;
    Array.prototype[Symbol.iterator] = function counted(this: unknown[]) {
      iterations += 1;
      return iterator.call(this);
    };
    try {
      for (let i = 0; i < 100; i += 1) kit.update(1 / 60, null);
    } finally {
      Array.prototype[Symbol.iterator] = iterator;
    }
    expect(iterations).toBe(0);
    expect(updates).toBe(500);
    kit.dispose();
  });

  it("notifies quality listeners only on a change", () => {
    const kit = createRendererKit({ quality: "high" });
    const listener = vi.fn();
    const off = kit.onQualityChange(listener);
    kit.setQuality("high");
    kit.setQuality("low");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith("low");
    expect(kit.quality).toBe("low");
    off();
    kit.setQuality("medium");
    expect(listener).toHaveBeenCalledTimes(1);
    kit.dispose();
  });

  it("holds a reduced-motion flag, off by default, and notifies listeners only on a change", () => {
    const kit = createRendererKit();
    expect(kit.reducedMotion).toBe(false);
    const listener = vi.fn();
    const off = kit.onReducedMotionChange(listener);
    kit.setReducedMotion(false);
    expect(listener).not.toHaveBeenCalled();
    kit.setReducedMotion(true);
    expect(kit.reducedMotion).toBe(true);
    expect(listener).toHaveBeenCalledWith(true);
    kit.setReducedMotion(true);
    expect(listener).toHaveBeenCalledTimes(1);
    off();
    kit.setReducedMotion(false);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(kit.reducedMotion).toBe(false);
    kit.dispose();
  });

  it("can start with reduced motion on", () => {
    const kit = createRendererKit({ reducedMotion: true });
    expect(kit.reducedMotion).toBe(true);
    kit.dispose();
  });

  it("disposes every geometry and material it created", () => {
    const kit = createRendererKit();
    for (const key of ALL_MODEL_KEYS) kit.registry.createSync(key);
    kit.dispose();
    const g = kit.geometries.stats();
    const m = kit.materials.stats();
    expect(g.created).toBeGreaterThan(0);
    expect(g.disposed).toBe(g.created);
    expect(m.disposed).toBe(m.created);
  });
});

describe("dispose with a throwing resource", () => {
  it("disposes the others, then rethrows the first error", () => {
    const kit = createRendererKit();
    const calls: string[] = [];
    kit.own({ dispose: () => calls.push("a") });
    kit.own({
      dispose: () => {
        calls.push("b");
        throw new Error("b failed");
      },
    });
    kit.own({
      dispose: () => {
        calls.push("c");
        throw new Error("c failed");
      },
    });
    expect(() => kit.dispose()).toThrow("c failed");
    expect(calls).toEqual(["c", "b", "a"]);
    expect(kit.disposed).toBe(true);
    expect(kit.geometries.stats().disposed).toBe(kit.geometries.stats().created);
    expect(() => kit.dispose()).not.toThrow();
  });
});
