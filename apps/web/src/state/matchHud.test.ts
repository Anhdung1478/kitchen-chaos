import { beforeEach, describe, expect, it } from "vitest";
import { makeMatchStart } from "../game/testing/snapshots";
import { useMatchHud } from "./matchHud";

beforeEach(() => useMatchHud.getState().reset());

describe("useMatchHud", () => {
  it("starts with no match, a good connection and nothing open", () => {
    const s = useMatchHud.getState();
    expect(s.phase).toBe("none");
    expect(s.countdown).toBeNull();
    expect(s.score).toBe(0);
    expect(s.combo).toBe(1);
    expect(s.timerSeconds).toBe(0);
    expect(s.orders).toEqual([]);
    expect(s.connection).toBe("good");
    expect(s.result).toBeNull();
    expect(s.saved).toBeNull();
    expect(s.overlayOpen).toBe(false);
    expect(s.captureActive).toBe(false);
  });

  it("set changes only the given fields", () => {
    useMatchHud.getState().set({ score: 120, connection: "lagging" });
    const s = useMatchHud.getState();
    expect(s.score).toBe(120);
    expect(s.connection).toBe("lagging");
    expect(s.combo).toBe(1);
    expect(s.phase).toBe("none");
  });

  it("reset restores every field", () => {
    const start = makeMatchStart();
    useMatchHud.getState().set({
      phase: "ended",
      countdown: 0,
      score: 300,
      overlayOpen: true,
      captureActive: true,
      saved: { matchId: start.matchId, personalBests: {}, openedStages: {} },
    });
    useMatchHud.getState().reset();
    const s = useMatchHud.getState();
    expect(s.phase).toBe("none");
    expect(s.countdown).toBeNull();
    expect(s.score).toBe(0);
    expect(s.overlayOpen).toBe(false);
    expect(s.captureActive).toBe(false);
    expect(s.saved).toBeNull();
  });
});
