// The steps Milestone 12 put into the tick (milestone-12.md §B1): a chef who is out, afterMoveStep
// after each input and before the held work, and hitByCars after the chef push. The two calls are watched;
// what they do has its own tests.
import type { GameEvent } from "@kc/shared";
import { PLAYER_FLAG } from "@kc/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as environment from "../environment";
import { TICK_DT, type ChefBody } from "../physics";
import { buildSnapshot } from "../snapshot";
import { useFixtureContent } from "../testing/content";
import { LEVEL_KITCHEN, LEVEL_OPEN, withLevel } from "../testing/fixtures";
import { give, ingredientInit, putOn } from "../testing/items";
import { newMatch, placeChef } from "../testing/match";
import { feed, runTicks, startPlaying } from "../testing/run";
import { getPlayer, setPlayerConnected } from "./players";
import { tickMatch } from "./tick";
import type { MatchState, PlayerState, Slot } from "./types";

vi.mock("../environment", async (original) => ({
  ...(await original<typeof import("../environment")>()),
  afterMoveStep: vi.fn(),
  hitByCars: vi.fn(),
}));
const afterMoveStep = vi.mocked(environment.afterMoveStep);
const hitByCars = vi.mocked(environment.hitByCars);

useFixtureContent();
beforeEach(() => {
  afterMoveStep.mockReset();
  hitByCars.mockReset();
});

const ROOM = withLevel(LEVEL_OPEN, { durationSeconds: 60 });

function player(s: MatchState, slot: Slot): PlayerState {
  const p = getPlayer(s, slot);
  if (p === null) throw new Error(`no player in slot ${slot}`);
  return p;
}

function playing(): MatchState {
  const s = newMatch({ level: ROOM });
  startPlaying(s);
  afterMoveStep.mockReset();
  hitByCars.mockReset();
  return s;
}

describe("the step after each input", () => {
  it("comes after every input, with the place before that input, and once in a tick without one", () => {
    const s = playing();
    const seen: [number, { x: number; y: number }, { x: number; y: number }][] = [];
    afterMoveStep.mockImplementation((_level, _envs, atTick, before, body) => {
      seen.push([atTick, { ...before }, { x: body.x, y: body.y }]);
    });
    const from = { x: player(s, 0).body.x, y: player(s, 0).body.y };
    // Three waiting inputs: the tick takes two of them.
    for (let i = 0; i < 3; i++) feed(s, 0, { mx: 1 });
    tickMatch(s, TICK_DT);
    expect(player(s, 0).input.ackSeq).toBe(2);
    const other = { x: player(s, 1).body.x, y: player(s, 1).body.y };
    const to = { x: player(s, 0).body.x, y: player(s, 0).body.y };
    const between = seen[0]?.[2] ?? from;
    expect(between.x).toBeGreaterThan(from.x);
    expect(to.x).toBeGreaterThan(between.x);
    expect(seen).toEqual([
      [s.tick, from, between],
      [s.tick, between, to],
      [s.tick, other, other],
    ]);
  });

  it("comes after the brake of a chef nobody steers, with the place before the brake", () => {
    const s = playing();
    setPlayerConnected(s, 0, false);
    placeChef(s, 0, 2.5, 1.5, 0);
    player(s, 0).body.vx = 3;
    tickMatch(s, TICK_DT);
    const to = player(s, 0).body.x;
    expect(to).toBeGreaterThan(2.5);
    const mine = afterMoveStep.mock.calls.filter((call) => call[4] === player(s, 0).body);
    expect(mine.map((call) => call[3])).toEqual([{ x: 2.5, y: 1.5 }]);
  });

  it("comes after E and Q of its input and before the next input, which acts from the pushed place", () => {
    const s = playing();
    placeChef(s, 0, 2.5, 1.5, 0);
    give(s, 0, ingredientInit("pork"));
    const held: boolean[] = [];
    afterMoveStep.mockImplementation((_level, _envs, _t, _before, body: ChefBody) => {
      if (body !== player(s, 0).body) return;
      held.push(player(s, 0).heldItemId !== null);
      body.y += 0.1;
    });
    // Of three waiting inputs the tick takes two; the second throws.
    feed(s, 0);
    feed(s, 0, { throw: true });
    feed(s, 0);
    tickMatch(s, TICK_DT);
    expect(held).toEqual([true, false]);
    const [item] = [...s.items.values()].filter((i) => i.def === "pork");
    expect(item?.loc).toMatchObject({ kind: "flying", y: 1.6 });
  });

  it("comes before the held work: a chef pushed away from the board does not chop", () => {
    const s = newMatch({ level: LEVEL_KITCHEN });
    startPlaying(s);
    putOn(s, 9, ingredientInit("pork")); // the board at (1, 3)
    placeChef(s, 0, 2.5, 3.5, 128);
    feed(s, 0, { prep: true });
    tickMatch(s, TICK_DT);
    expect(player(s, 0).activity.chopping).toBe(true);
    afterMoveStep.mockImplementation((_level, _envs, _t, _before, body: ChefBody) => {
      if (body === player(s, 0).body) body.x = 6.5;
    });
    feed(s, 0, { prep: true });
    tickMatch(s, TICK_DT);
    expect(player(s, 0).activity.chopping).toBe(false);
  });

  it("does not run in the countdown or after the finish, and neither do the cars", () => {
    const s = newMatch({ level: withLevel(LEVEL_OPEN, { durationSeconds: 1 }) });
    runTicks(s, s.startsAtTick - 1);
    expect(afterMoveStep).not.toHaveBeenCalled();
    expect(hitByCars).not.toHaveBeenCalled();
    runTicks(s, 100);
    expect(s.phase).toBe("finished");
    expect(hitByCars).toHaveBeenCalledTimes(60);
    expect(afterMoveStep).toHaveBeenCalledTimes(120);
  });
});

describe("the cars", () => {
  it("come after the chef push, and their events stand after the chefs'", () => {
    const s = playing();
    placeChef(s, 0, 2.5, 1.5, 0);
    placeChef(s, 1, 2.6, 1.5, 0);
    let apart = 0;
    hitByCars.mockImplementation((state: MatchState, events: GameEvent[]) => {
      apart = player(state, 1).body.x - player(state, 0).body.x;
      events.push({ e: "knockedOut", slot: 0, x: 250, y: 150 });
    });
    feed(s, 0, { throw: true });
    const events = tickMatch(s, TICK_DT);
    expect(apart).toBeGreaterThan(0.1);
    expect(events.at(-1)).toEqual({ e: "knockedOut", slot: 0, x: 250, y: 150 });
  });
});

describe("a chef who is out", () => {
  /** Slot 0 is out from the present tick for `ticks` ticks. */
  function knockOut(s: MatchState, ticks: number): PlayerState {
    const p = player(s, 0);
    p.outUntilTick = s.tick + ticks;
    return p;
  }

  it("has its inputs taken and acknowledged, and they do nothing", () => {
    const s = newMatch({ level: LEVEL_KITCHEN });
    startPlaying(s);
    putOn(s, 9, ingredientInit("pork"));
    placeChef(s, 0, 2.5, 3.5, 128);
    const p = knockOut(s, 30);
    p.input.lastPrep = true;
    p.activity.chopping = true;
    const body = { ...p.body };
    afterMoveStep.mockReset();
    for (let i = 1; i <= 20; i++) {
      feed(s, 0, { mx: 1, dash: true, interact: true, throw: true, prep: true });
      expect(tickMatch(s, TICK_DT).filter((e) => e.e !== "orderNew")).toEqual([]);
      expect(p.input.ackSeq).toBe(i);
      expect(p.input.lastPrep).toBe(false);
    }
    expect(p.body).toEqual(body);
    expect(p.heldItemId).toBeNull();
    expect(p.activity).toEqual({ chopping: false, washing: false, spraying: false });
    expect(afterMoveStep.mock.calls.every((call) => call[4] !== p.body)).toBe(true);
  });

  it("is not pushed and pushes nobody", () => {
    const s = playing();
    const p = knockOut(s, 30);
    placeChef(s, 1, p.body.x + 0.1, p.body.y, 0);
    const bodies = [{ ...p.body }, { ...player(s, 1).body }];
    runTicks(s, 5);
    expect([p.body, player(s, 1).body]).toEqual(bodies);
  });

  it("comes back on its tick, before the inputs of that tick", () => {
    const s = playing();
    const p = knockOut(s, 3);
    const x = p.body.x;
    for (let i = 0; i < 2; i++) {
      feed(s, 0, { mx: 1 });
      expect(tickMatch(s, TICK_DT)).toEqual([]);
    }
    expect(p.body.x).toBe(x);
    feed(s, 0, { mx: 1 });
    expect(tickMatch(s, TICK_DT)).toEqual([{ e: "chefBack", slot: 0 }]);
    expect(p.outUntilTick).toBeNull();
    expect(p.body.x).toBeGreaterThan(x);
    expect(tickMatch(s, TICK_DT)).toEqual([]);
  });

  it("comes back while disconnected too, and stays where it is", () => {
    const s = playing();
    const p = knockOut(s, 3);
    setPlayerConnected(s, 0, false);
    const body = { ...p.body };
    expect(runTicks(s, 3)).toEqual([
      { e: "playerLeft", slot: 0 },
      { e: "chefBack", slot: 0 },
    ]);
    expect(p.body).toEqual(body);
  });

  it("has the flag `out` in every player's snapshot, and only while it is out", () => {
    const s = playing();
    const flags = (viewer: number): number[] =>
      buildSnapshot(s, viewer, false).players.map((q) => q.flags & PLAYER_FLAG.out);
    expect(flags(0)).toEqual([0, 0]);
    knockOut(s, 1);
    expect(flags(0)).toEqual([PLAYER_FLAG.out, 0]);
    expect(flags(1)).toEqual([PLAYER_FLAG.out, 0]);
    runTicks(s, 1);
    expect(flags(1)).toEqual([0, 0]);
  });
});
