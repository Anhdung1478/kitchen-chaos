// Walkers push a chef after each input (milestone-12.md §B1, §B2), as the client's prediction does, so
// an uneven link changes nothing: ticks with two inputs and with none. Through queueInput and the
// real tick, on small layouts with the fixture content and on Rush Hour with the real content.
import { UPCOMING_LEVELS, type CarsDef, type LevelDef } from "@kc/game-content";
import { INPUT_MAX_PER_TICK, INPUT_QUEUE_MAX } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { envSnaps, predictAfterMove, walkersAt, type WalkerAt } from "../environment";
import { isWalkableTile, loadLevel } from "../level";
import {
  isSolid,
  resolveTileCollision,
  stepMovement,
  TICK_DT,
  toMoveInput,
  type ChefBody,
} from "../physics";
import { createRng, type Rng } from "../rng";
import { useFixtureContent } from "../testing/content";
import { LEVEL_OPEN, withLevel } from "../testing/fixtures";
import { newMatch, placeChef } from "../testing/match";
import { feed, startPlaying } from "../testing/run";
import { LEVEL_STREET } from "../testing/street";
import { getPlayer } from "./players";
import { tickMatch } from "./tick";
import type { MatchState, PlayerState } from "./types";

const CHEF = 0.35;
const R = 0.65;

const FIELD = [
  "#########", // y 0
  "#1.....2#", // y 1
  "#.......#", // y 2
  "H.......H", // y 3
  "#.......#", // y 4
  "#3.....4#", // y 5
  "#########", // y 6
];
/** One lane, one tile wide, with the spawns in a room of their own. */
const LANE = ["#########", "#1234...#", "#########", "H.......H", "#########"];

/** One walker every 100 s along row 3, 0.025 tiles per tick from (0.5, 3.5). */
function walk(grid: string[], over: Partial<LevelDef> = {}): LevelDef {
  const path = [
    { x: 0, y: 3 },
    { x: 8, y: 3 },
  ];
  const route = { path, speed: 1.5, everySeconds: 100, offsetSeconds: 0 };
  return withLevel(LEVEL_OPEN, {
    id: "fx-per-input",
    grid,
    environment: [{ id: "walkers", routes: [{ ...route, looks: ["shopper"] }] }],
    durationSeconds: 60,
    ...over,
  });
}

function chefOf(s: MatchState): PlayerState {
  const p = getPlayer(s, 0);
  if (p === null) throw new Error("no player");
  return p;
}

function people(s: MatchState): WalkerAt[] {
  const env = s.env.find((e) => e.id === "walkers");
  if (env?.id !== "walkers") throw new Error("no walkers");
  return walkersAt(s.level, env.def, s.tick - env.sinceTick);
}

function dist(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));
}

/** A chef alone, on the last tick before the walker of row 3 is at (4, 3.5). */
function beforeFour(grid: string[], x: number, y: number, facing = 0): MatchState {
  const s = newMatch({ level: walk(grid), slots: [0] });
  startPlaying(s);
  while (s.tick < s.startsAtTick + 139) tickMatch(s, TICK_DT);
  placeChef(s, 0, x, y, facing);
  return s;
}

describe("on the fixture layouts", () => {
  useFixtureContent();

  it.each([
    ["walks into the walker's back", 3.36, 3.45, { mx: 1 }],
    ["dashes into the walker's back", 3.3, 3.45, { mx: 1, dash: true as const }],
    ["walks against the walker", 4.63, 3.6, { mx: -1 }],
    ["dashes against the walker", 4.8, 3.5, { mx: -1, dash: true as const }],
    ["walks past the walker", 4.3, 4.0, { mx: -1, my: -0.3 }],
  ])("a tick with two inputs of a chef who %s equals two steps of the client", (_n, x, y, f) => {
    const s = beforeFour(FIELD, x, y);
    const mine: ChefBody = { ...chefOf(s).body };
    const level = loadLevel(walk(FIELD), 1);
    const snaps = envSnaps(s);
    for (let i = 0; i < 3; i++) feed(s, 0, f); // two of the three are taken
    const ack = chefOf(s).input.ackSeq;
    tickMatch(s, TICK_DT);
    expect(chefOf(s).input.ackSeq).toBe(ack + 2);
    let pushes = 0;
    for (let i = 0; i < 2; i++) {
      const before = { x: mine.x, y: mine.y };
      stepMovement(mine, toMoveInput({ my: 0, ...f }), level.world, TICK_DT);
      const moved = { ...mine };
      predictAfterMove(level, snaps, s.tick, before, mine);
      if (moved.x !== mine.x || moved.y !== mine.y) pushes += 1;
    }
    expect(pushes).toBeGreaterThan(0);
    expect(chefOf(s).body).toEqual(mine);
  });

  it("the put-back undoes only the step that came too close, not the one before it", () => {
    // In the lane, 0.80 before the walker: one dash step of 11/60 tiles ends at 0.62, too close. From
    // 0.99 the first step ends at 0.81, and only the second is undone.
    const s = beforeFour(LANE, 4.99, 3.5, 128);
    for (let i = 0; i < 3; i++) feed(s, 0, { mx: -1, dash: true });
    tickMatch(s, TICK_DT);
    expect(chefOf(s).body.x).toBeCloseTo(4.99 - 11 / 60, 9);
    expect(chefOf(s).body.vx).toBe(0);
  });

  it("two inputs are pushed twice, a tick without an input once", () => {
    // Beside the walker at (4, 3.5): straight away from it, 0.12 at a time.
    const twice = beforeFour(FIELD, 4, 3.8);
    for (let i = 0; i < 3; i++) feed(twice, 0);
    tickMatch(twice, TICK_DT);
    expect(chefOf(twice).body.y).toBeCloseTo(3.8 + 0.24, 9);

    const silent = beforeFour(FIELD, 4, 3.8);
    tickMatch(silent, TICK_DT);
    expect(chefOf(silent).body.y).toBeCloseTo(3.8 + 0.12, 9);
  });

  it.each([
    ["walking", {}],
    ["dashing", { dash: true as const }],
  ])("nobody gets through a walker in a lane by %s on an uneven link", (_name, fields) => {
    for (const mx of [1, -1]) {
      const s = newMatch({ level: walk(LANE), slots: [0] });
      startPlaying(s);
      for (let i = 0; i < (mx === 1 ? 120 : 20); i++) tickMatch(s, TICK_DT);
      placeChef(s, 0, mx === 1 ? 1.5 : 5.5, 3.5, mx === 1 ? 0 : 128);
      const link = unevenLink(createRng(5));
      let doubles = 0;
      let nearest = 10;
      for (let i = 0; i < 180; i++) {
        const w = people(s)[0];
        if (w === undefined) break;
        const was = chefOf(s).body.x;
        for (let k = link(); k > 0; k--) feed(s, 0, { mx, ...fields });
        const ack = chefOf(s).input.ackSeq;
        tickMatch(s, TICK_DT);
        if (chefOf(s).input.ackSeq === ack + 2) doubles += 1;
        const now = people(s)[0];
        if (now === undefined) break;
        const x = chefOf(s).body.x;
        nearest = Math.min(nearest, Math.abs(now.x - x));
        // Behind the walker: never past the edge. Ahead: never a step into the walker, who walks on.
        if (mx === 1) expect(now.x - x).toBeGreaterThanOrEqual(R - 1e-6);
        else if (now.x < x)
          expect(x - now.x).toBeGreaterThanOrEqual(Math.min(R, was - now.x) - 1e-6);
      }
      expect(doubles).toBeGreaterThan(10);
      expect(nearest).toBeLessThan(R + 0.05);
    }
  });

  const beside = (edge: string, east: boolean): LevelDef => {
    const lane = { axis: "x", at: 3, direction: 1, vehicle: "van" } as const;
    const cars: CarsDef = {
      id: "cars",
      lanes: [{ ...lane, everySeconds: 7, offsetSeconds: 6 }],
    };
    const path = (y: number) => (east ? [0, 10] : [10, 0]).map((x) => ({ x, y }));
    const route = { speed: 1.4, offsetSeconds: 0, looks: ["shopper" as const] };
    return withLevel(LEVEL_OPEN, {
      id: "fx-beside",
      grid: [
        "###########", // y 0
        edge, // y 1
        "H.........H", // y 2
        "H:::::::::H", // y 3
        "H.........H", // y 4
        edge, // y 5
        "#1234.....#", // y 6
        "###########", // y 7
      ],
      environment: [
        {
          id: "walkers",
          routes: [
            { ...route, path: path(2), everySeconds: 3 },
            { ...route, path: path(4), everySeconds: 4 },
          ],
        },
        cars,
      ],
      durationSeconds: 120,
    });
  };

  it.each([
    ["the street", LEVEL_STREET],
    ["two pavements, walkers going east", beside("#.........#", true)],
    ["two pavements, walkers going west", beside("#.........#", false)],
    ["pavements with a wall behind them, going east", beside("###########", true)],
    ["pavements with a wall behind them, going west", beside("###########", false)],
  ])("%s: never onto the road, into a wall or in front of a car", (_name, level) => {
    expectSafe(level, 7);
    expectSafe(level, 8);
  });
});

describe("on Rush Hour, with the real content", () => {
  it.each([1, 2, 3, 4])(
    "seed %i: never onto the road, into a wall or in front of a car",
    (seed) => {
      const level = UPCOMING_LEVELS.find((l) => l.id === "rush-hour");
      if (level === undefined) throw new Error("no rush-hour");
      expectSafe(level, seed);
    },
  );
});

/** How many inputs arrive before each tick: one is sent per tick, and now and then they are held up. */
function unevenLink(rng: Rng): () => number {
  let waiting = 0;
  let held = 0;
  return () => {
    waiting = Math.min(INPUT_QUEUE_MAX, waiting + 1);
    if (held > 0) held -= 1;
    else if (rng.next() < 0.3) held = 1 + rng.int(6);
    if (held > 0) return 0;
    const n = waiting;
    waiting = 0;
    return n;
  };
}

function overlapsSolid(s: MatchState, b: ChefBody): boolean {
  for (let ty = Math.floor(b.y - CHEF); ty <= Math.floor(b.y + CHEF); ty++) {
    for (let tx = Math.floor(b.x - CHEF); tx <= Math.floor(b.x + CHEF); tx++) {
      if (!isSolid(s.level.world, tx, ty)) continue;
      const near = {
        x: Math.min(Math.max(b.x, tx), tx + 1),
        y: Math.min(Math.max(b.y, ty), ty + 1),
      };
      if (dist(b, near) < CHEF - 1e-9) return true;
    }
  }
  return false;
}

/**
 * A whole match on an uneven link: a chef is put near a walker and off the road every 2 s, and stands,
 * walks or dashes along the road (which runs along x). In every tick the client's steps, input by
 * input, end where the server's chef does; no push brings the chef onto the road or into a wall; and
 * no car hits a chef off the road. A dash that glances off a station's corner may take the chef onto
 * the road by the chef's own movement: that ends the round.
 */
function expectSafe(level: LevelDef, seed: number): void {
  const s = newMatch({ level, slots: [0], seed });
  startPlaying(s);
  const p = chefOf(s);
  const snaps = envSnaps(s);
  const rng = createRng(seed);
  const link = unevenLink(rng);
  const isRoad = (b: { x: number; y: number }): boolean =>
    s.level.tiles[Math.floor(b.y) * s.level.width + Math.floor(b.x)] === "road";
  let input: { mx: number; dash?: true } = { mx: 0 };
  let placed = false;
  let pushedTwice = 0;
  for (let i = 0; s.phase === "playing"; i++) {
    if (i % 120 === 0) placed = false;
    const w = people(s)[rng.int(Math.max(1, people(s).length))];
    if (!placed && w !== undefined) {
      const b = { ...p.body, x: w.x + rng.next() * 3 - 1.5, y: w.y + rng.next() * 2 - 1 };
      if (isWalkableTile(s.level, Math.floor(b.x), Math.floor(b.y))) {
        resolveTileCollision(b, s.level.world);
        if (!isRoad(b) && !overlapsSolid(s, b)) {
          placeChef(s, 0, b.x, b.y, 0);
          p.input.queue = [];
          p.input.lastQueuedSeq = p.input.ackSeq; // so ackSeq counts the inputs applied
          input = { mx: rng.int(3) - 1, ...(rng.next() < 0.3 ? { dash: true as const } : {}) };
          placed = true;
        }
      }
    }
    for (let k = link(); k > 0; k--) feed(s, 0, input);
    const mine: ChefBody = { ...p.body };
    const ack = p.input.ackSeq;
    const events = tickMatch(s, TICK_DT);
    if (s.phase !== "playing") break;
    if (!placed) continue; // at the spawn, or still about to be placed

    const inputs = p.input.ackSeq - ack;
    let pushes = 0;
    let ownStepOntoRoad = false;
    for (let k = 0; k < Math.max(1, inputs); k++) {
      const before = { x: mine.x, y: mine.y };
      if (inputs > 0) {
        stepMovement(mine, toMoveInput({ my: 0, ...input }), s.level.world, TICK_DT);
      }
      const moved = { x: mine.x, y: mine.y };
      if (isRoad(moved)) ownStepOntoRoad = true;
      predictAfterMove(s.level, snaps, s.tick, before, mine);
      if (moved.x !== mine.x || moved.y !== mine.y) pushes += 1;
      const where = `(${mine.x}, ${mine.y}) at tick ${s.tick}, input ${k + 1} of ${inputs}`;
      if (!ownStepOntoRoad) expect(isRoad(mine), `pushed onto the road: ${where}`).toBe(false);
      expect(overlapsSolid(s, mine), `in a wall: ${where}`).toBe(false);
    }
    if (pushes === INPUT_MAX_PER_TICK) pushedTwice += 1;
    if (ownStepOntoRoad) {
      // Never by walking or standing: only a dash turns at a corner. The input is along the road.
      expect(input.dash, `own step onto the road without a dash at tick ${s.tick}`).toBe(true);
      placed = false;
      continue;
    }
    expect(events.filter((e) => e.e === "knockedOut")).toEqual([]);
    expect(p.body).toEqual(mine);
  }
  expect(pushedTwice, "ticks with two pushes").toBeGreaterThan(20);
}
