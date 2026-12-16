import type { Prompt } from "@kc/game-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useTargetStore } from "./target";

const base: Prompt = {
  target: { kind: "station", stationId: 3 },
  interact: { kind: "takeFromCrate" },
  prep: null,
  subject: "pork",
};

describe("useTargetStore", () => {
  afterEach(() => useTargetStore.getState().set(null));

  it("does not notify for an equal prompt (a new object with the same values)", () => {
    useTargetStore.getState().set(base);
    const listener = vi.fn();
    const off = useTargetStore.subscribe(listener);
    useTargetStore.getState().set({ ...base, target: { kind: "station", stationId: 3 } });
    useTargetStore.getState().set({ ...base, interact: { kind: "takeFromCrate" } });
    expect(listener).not.toHaveBeenCalled();
    off();
  });

  it("notifies when the target, the interact kind, the prep or the subject changes", () => {
    useTargetStore.getState().set(base);
    const listener = vi.fn();
    const off = useTargetStore.subscribe(listener);
    useTargetStore.getState().set({ ...base, target: { kind: "station", stationId: 4 } });
    useTargetStore.getState().set({ ...base, target: { kind: "floorItem", itemId: 4 } });
    useTargetStore.getState().set({ ...base, interact: { kind: "putDown" } });
    useTargetStore.getState().set({ ...base, prep: "chop" });
    useTargetStore.getState().set({ ...base, subject: "egg" });
    useTargetStore.getState().set(null);
    expect(listener).toHaveBeenCalledTimes(6);
    expect(useTargetStore.getState().prompt).toBeNull();
    off();
  });

  it("keeps the first of two equal prompts and treats two rejects as equal", () => {
    const reject: Prompt = {
      ...base,
      interact: { kind: "reject", reason: "occupied" },
      subject: null,
    };
    useTargetStore.getState().set(reject);
    const kept = useTargetStore.getState().prompt;
    const listener = vi.fn();
    const off = useTargetStore.subscribe(listener);
    useTargetStore.getState().set({ ...reject, interact: { kind: "reject", reason: "full" } });
    expect(listener).not.toHaveBeenCalled();
    expect(useTargetStore.getState().prompt).toBe(kept);
    useTargetStore.getState().set(null);
    useTargetStore.getState().set(null);
    expect(listener).toHaveBeenCalledTimes(1);
    off();
  });
});
