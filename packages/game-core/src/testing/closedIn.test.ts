// What a chef costs that is closed in by fire (firefighter.ts, driver.ts): it asks for a way every tick
// until something burns out, and a search in vain (findRoute in routes.ts) is by far the dearest thing
// the scripted chef does. Counted, not timed, so that the test says the same on every computer.
import { getLevel } from "@kc/game-content";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useFixtureContent } from "./content";
import { createDriver } from "./driver";
import { waitCarefully } from "./firefighter";
import { newMatch } from "./match";
import { findRoute } from "./routes";
import { startPlaying } from "./run";
import { drive, playToTheEnd, soloMatch } from "./solo";
import { eruptionOf, LEVEL_QUIET_VOLCANO } from "./volcano";

vi.mock("./routes", async (original) => {
  const real = await original<typeof import("./routes")>();
  return { ...real, findRoute: vi.fn(real.findRoute) };
});

/** The searches for a way since the last test, and those that found none. */
function searches(): { all: number; inVain: number } {
  const { results } = vi.mocked(findRoute).mock;
  return { all: results.length, inVain: results.filter((r) => r.value === null).length };
}

afterEach(() => {
  vi.mocked(findRoute).mockClear();
});

describe("a chef closed in by fire", () => {
  useFixtureContent();

  it("waits until the fire burns out without looking for a way every tick", () => {
    const s = newMatch({ level: LEVEL_QUIET_VOLCANO, slots: [0] });
    startPlaying(s);
    const d = createDriver(s, { careful: true });
    // Both tiles beside the chef at (1, 2) burn from the next tick on; the extinguisher is far away.
    const env = eruptionOf(s);
    env.phase = 2;
    env.sinceTick = s.tick;
    env.embers = [
      { x: 2, y: 2, landTick: s.tick + 1 },
      { x: 1, y: 3, landTick: s.tick + 1 },
    ];
    d.idle(1);
    const start = s.tick;
    // As firefighter.ts waits for a way to the extinguisher, on the counter at (5, 3).
    waitCarefully(d, 0, () => d.reachStation(0, 10), 2400, "wait for a way");
    expect(s.tick - start).toBeGreaterThan(1700); // it did wait
    expect(searches().inVain).toBeLessThan(10);
    expect(searches().all).toBeLessThan(60);
  });
});

describe("whole matches in which fire closes the chef in for long", () => {
  // Before the cheap question came first, these took 129 s and 159 s.
  it.each([41, 77])(
    "crater-kitchen, seed %i: few searches in vain",
    (seed) => {
      const solo = drive(soloMatch(getLevel("crater-kitchen"), seed), true);
      playToTheEnd(solo, true);
      expect(solo.d.state.phase).toBe("finished");
      expect(searches().all).toBeGreaterThan(100);
      expect(searches().inVain).toBeLessThan(10);
    },
    60_000,
  );
});
