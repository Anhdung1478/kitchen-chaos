// The seam a walker's push hangs on: afterMoveStep on the server and predictAfterMove on the client
// give the mechanic the same values. The walkers' own afterMove is replaced by one that notes them.
import { describe, expect, it, vi } from "vitest";
import { loadLevel } from "../level";
import type { ChefBody } from "../physics";
import { useFixtureContent } from "../testing/content";
import { LEVEL_WATER, withLevel } from "../testing/fixtures";
import { newMatch } from "../testing/match";
import { LEVEL_WALKERS } from "../testing/mechanicLevels";
import { afterMoveStep, predictAfterMove } from "./mechanics";
import { envSnaps } from "./snaps";

const afterMove = vi.hoisted(() => vi.fn());
vi.mock("./walkers", async (original) => {
  const real = await original<typeof import("./walkers")>();
  return { ...real, walkers: { ...real.walkers, afterMove } };
});

useFixtureContent();

const BEFORE = { x: 1.5, y: 2.5 };
const body = (): ChefBody => ({
  x: 1.57,
  y: 2.5,
  vx: 4.2,
  vy: 0,
  facing: 0,
  dashTicks: 0,
  dashCooldownTicks: 0,
});

describe("the step after a chef moved", () => {
  it("asks each mechanic that wants it, on the server and in the prediction alike", () => {
    const s = newMatch({ level: LEVEL_WALKERS });
    afterMove.mockReset().mockImplementation((_env, _level, _t, _before, b: ChefBody) => {
      b.x += 0.1;
    });
    const server = body();
    afterMoveStep(s.level, s.env, 200, BEFORE, server);
    const client = body();
    predictAfterMove(s.level, envSnaps(s), 200, BEFORE, client);
    expect(afterMove.mock.calls).toEqual([
      [s.env[0], s.level, 200, BEFORE, server],
      [s.env[0], s.level, 200, BEFORE, client],
    ]);
    expect(server.x).toBeCloseTo(1.67, 12);
    expect(client).toEqual(server);
  });

  it("does nothing for a mechanic without it, and nothing without mechanics", () => {
    afterMove.mockReset();
    const s = newMatch({ level: LEVEL_WATER });
    const b = body();
    afterMoveStep(s.level, s.env, 200, BEFORE, b);
    predictAfterMove(s.level, envSnaps(s), 200, BEFORE, b);
    afterMoveStep(s.level, [], 200, BEFORE, b);
    predictAfterMove(s.level, [], 200, BEFORE, b);
    expect(b).toEqual(body());
    expect(afterMove).not.toHaveBeenCalled();
  });

  it("throws on an unknown mechanic, as the step before the move does", () => {
    const level = loadLevel(withLevel(LEVEL_WATER, {}), 2);
    const snaps = [{ id: "flood", phase: 0, since: 0 }];
    expect(() => predictAfterMove(level, snaps, 200, BEFORE, body())).toThrow(
      "unknown environment mechanic: flood",
    );
  });
});
