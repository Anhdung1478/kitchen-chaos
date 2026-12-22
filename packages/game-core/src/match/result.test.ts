import { MatchResultSchema } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { useFixtureContent } from "../testing/content";
import { LEVEL_OPEN } from "../testing/fixtures";
import { runTicks, startPlaying } from "../testing/run";
import { createMatch } from "./create";
import { removePlayer } from "./players";
import { buildResult } from "./result";
import type { MatchState, Slot } from "./types";

useFixtureContent();

const MATCH_ID = "11111111-1111-4111-8111-111111111111";
const uid = (n: number): string => `00000000-0000-4000-8000-00000000000${n}`;

function make(slots: Slot[]): MatchState {
  return createMatch({
    matchId: MATCH_ID,
    level: LEVEL_OPEN,
    players: slots.map((slot) => ({
      slot,
      userId: uid(slot),
      chefId: "tomato",
      displayName: `P${slot}`,
    })),
    seed: 1,
  });
}

function finished(slots: Slot[]): MatchState {
  const s = make(slots);
  startPlaying(s);
  runTicks(s, s.endsAtTick - s.tick);
  return s;
}

describe("buildResult", () => {
  it("throws during countdown and playing", () => {
    const s = make([0, 1]);
    expect(() => buildResult(s)).toThrow();
    startPlaying(s);
    expect(s.phase).toBe("playing");
    expect(() => buildResult(s)).toThrow();
  });

  it("summarises a finished match, players in slot order including removed ones", () => {
    const s = make([2, 0, 1]);
    startPlaying(s);
    removePlayer(s, 1);
    runTicks(s, s.endsAtTick - s.tick);
    expect(s.phase).toBe("finished");
    expect(s.endsAtTick).toBe(481);
    const r = buildResult(s);
    expect(r).toMatchObject({
      matchId: MATCH_ID,
      levelId: s.levelId,
      playerCount: 3,
      score: 0,
      stars: 0,
      starThresholds: s.profile.starThresholds,
      ordersCompleted: s.scoring.ordersCompleted,
      ordersFailed: s.scoring.ordersFailed,
      tipsTotal: s.scoring.tipsTotal,
      bestCombo: 1,
    });
    expect(r.players.map((p) => p.slot)).toEqual([0, 1, 2]);
    expect(r.players.map((p) => p.userId)).toEqual([uid(0), uid(1), uid(2)]);
    expect(r.players.map((p) => p.displayName)).toEqual(["P0", "P1", "P2"]);
    expect(r.players.every((p) => p.chefId === "tomato")).toBe(true);
  });

  it("returns copies of stats and thresholds", () => {
    const s = finished([0, 1]);
    const r = buildResult(s);
    const thresholds = [...s.profile.starThresholds];
    const dishes = s.players[0]?.stats.ordersDelivered;
    r.starThresholds[0] = 999;
    const first = r.players[0];
    if (first === undefined) throw new Error("no player");
    first.stats.ordersDelivered = 99;
    expect([...s.profile.starThresholds]).toEqual(thresholds);
    expect(s.players[0]?.stats.ordersDelivered).toBe(dishes);
    expect(r.players[0]?.stats).not.toBe(s.players[0]?.stats);
  });

  it("parses with the shared schema", () => {
    const parsed = MatchResultSchema.safeParse(buildResult(finished([0, 1])));
    expect(parsed.success, JSON.stringify(parsed)).toBe(true);
  });
});
