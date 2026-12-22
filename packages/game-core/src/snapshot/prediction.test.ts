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

/** The distance after 30 ticks between slot 0 and a replay of its inputs from its own snapshot. */
function replayError(x: number, y: number, input: Omit<InputMsg, "seq">): number {
  const s = newMatch();
  startPlaying(s);
  const p = getPlayer(s, 0);
  if (p === null) throw new Error("no chef");
  Object.assign(p.body, { x, y, vx: 0, vy: 0 });
  const own = buildSnapshot(s, 0, true).players.find((e) => e.slot === 0);
  if (own === undefined) throw new Error("no own PlayerSnap");
  const body = bodyFromSnap(own);
  const world = loadLevel(LEVEL_KITCHEN, 2).world;
  for (let t = 0; t < 30; t++) {
    const msg = feed(s, 0, t === 0 ? { ...input, dash: true } : input);
    runTicks(s, 1);
    stepMovement(body, toMoveInput(msg), world, TICK_DT);
  }
  return Math.hypot(body.x - p.body.x, body.y - p.body.y);
}

describe("client prediction from a keyframe", () => {
  it("a dash almost head-on into a tile corner ends where the server's does", () => {
    // A hundredth of a tile decides which way round the corner the dash goes, so the replay has to
    // start from the very place the server has.
    const corner = { x: 6, y: 5 }; // the island's lower right corner
    let worst = 0;
    for (let i = -40; i <= 40; i++) {
      const x = corner.x + i * 0.00037;
      worst = Math.max(worst, replayError(x, corner.y + 1.2, { mx: 0, my: -1, prep: false }));
    }
    expect(worst).toBeLessThan(1e-6);
  });

  it("replaying the same inputs from the own PlayerSnap ends where the server's chef is", () => {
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
    expect(Math.hypot(body.x - server.x, body.y - server.y)).toBeLessThanOrEqual(1e-9);
    expect(body.facing).toBe(server.facing);
  });
});
