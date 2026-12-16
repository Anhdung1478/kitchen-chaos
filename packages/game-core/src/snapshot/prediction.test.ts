import type { InputMsg } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { loadLevel } from "../level";
import { getPlayer } from "../match";
import { bodyFromSnap, stepMovement, TICK_DT, toMoveInput } from "../physics";
import { useFixtureContent } from "../testing/content";
import { LEVEL_KITCHEN } from "../testing/fixtures";
import { feed, runTicks, startPlaying } from "../testing/run";
import { newMatch } from "../testing/match";
import { buildSnapshot } from "./build";

useFixtureContent();

/** 120 ticks for slot 0 (spawn (1, 2)): down, a dash to the right, a diagonal into the wall row, a stop. */
function script(tick: number): Omit<InputMsg, "seq"> {
  if (tick < 30) return { mx: 0, my: 1, prep: false };
  if (tick === 30) return { mx: 1, my: 0, prep: false, dash: true };
  if (tick < 60) return { mx: 1, my: 0, prep: false };
  if (tick < 100) return { mx: 0.6, my: -0.8, prep: false };
  return { mx: 0, my: 0, prep: false };
}

describe("client prediction from a keyframe", () => {
  it("replaying the same inputs from the own PlayerSnap ends within 0.005 tiles of the server", () => {
    const s = newMatch();
    startPlaying(s);
    const own = buildSnapshot(s, 0, true).players.find((p) => p.slot === 0);
    if (own === undefined) throw new Error("no own PlayerSnap");
    const body = bodyFromSnap(own);
    const world = loadLevel(LEVEL_KITCHEN, 2).world;

    for (let t = 0; t < 120; t++) {
      const msg = feed(s, 0, script(t));
      runTicks(s, 1);
      stepMovement(body, toMoveInput(msg), world, TICK_DT);
    }

    const server = getPlayer(s, 0)?.body;
    if (server === undefined) throw new Error("no server chef");
    expect(getPlayer(s, 0)?.input.ackSeq).toBe(120);
    // the chef really travelled, and touched the wall row
    expect(Math.abs(server.x - 1.5) + Math.abs(server.y - 2.5)).toBeGreaterThan(2);
    expect(Math.sqrt((body.x - server.x) ** 2 + (body.y - server.y) ** 2)).toBeLessThanOrEqual(
      0.005,
    );
    expect(body.facing).toBe(server.facing);
  });
});
