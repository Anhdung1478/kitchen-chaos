// The walkers: where they are, and how they push a chef (milestone-12.md §B2). Expected places are
// worked out by hand: chefRadius 0.35 + walkerRadius 0.3 = 0.65, at most 0.12 per tick.
import type { CarsDef, EnvMechanicDef, LevelDef, WalkerRoute, WalkersDef } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { isWalkableTile, loadLevel } from "../level";
import { getPlayer, setPlayerConnected, tickMatch, type MatchState, type Slot } from "../match";
import {
  isSolid,
  resolveTileCollision,
  stepMovement,
  TICK_DT,
  toMoveInput,
  type ChefBody,
  type CollisionWorld,
} from "../physics";
import { createRng } from "../rng";
import { useFixtureContent } from "../testing/content";
import { LEVEL_OPEN, withLevel } from "../testing/fixtures";
import { newMatch, placeChef } from "../testing/match";
import { feed, runTicks, startPlaying } from "../testing/run";
import { LEVEL_STREET, pushedOntoRoad } from "../testing/street";
import { afterMoveStep, predictAfterMove, predictEnvStep } from "./mechanics";
import { envSnaps } from "./snaps";
import { walkersAt, type WalkerAt } from "./walkers";

useFixtureContent();

const CHEF = 0.35;
const R = 0.65;
const PUSH = 0.12;

type Point = { x: number; y: number };

function route(path: [number, number][], over: Partial<WalkerRoute> = {}): WalkerRoute {
  return {
    path: path.map(([x, y]) => ({ x, y })),
    speed: 1.5,
    everySeconds: 100,
    offsetSeconds: 0,
    looks: ["shopper"],
    ...over,
  };
}

function street(grid: string[], routes: WalkerRoute[], more: EnvMechanicDef[] = []): LevelDef {
  return withLevel(LEVEL_OPEN, {
    id: "fx-walk",
    grid,
    environment: [{ id: "walkers", routes }, ...more],
    durationSeconds: 60,
  });
}

const FIELD = [
  "#########", // y 0
  "#1.....2#", // y 1
  "#.......#", // y 2
  "H.......H", // y 3
  "#.......#", // y 4
  "#3.....4#", // y 5
  "#########", // y 6
];
const EAST = route([
  [0, 3],
  [8, 3],
]);
/** 1.5 tiles/s is 0.025 per tick: after 140 ticks the walker of EAST is at (4, 3.5). */
const AT_FOUR = 140;

/** One lane, one tile wide, with the spawns in a room of their own. */
const LANE = [
  "#########", // y 0
  "#1234...#", // y 1
  "#########", // y 2
  "H.......H", // y 3
  "#########", // y 4
];

function chef(x: number, y: number, over: Partial<ChefBody> = {}): ChefBody {
  return { x, y, vx: 0, vy: 0, facing: 0, dashTicks: 0, dashCooldownTicks: 0, ...over };
}

function dist(a: Point, b: Point): number {
  return Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));
}

/** The body after the step, `t` ticks into play; `before` is its own place unless given. */
function pushed(level: LevelDef, t: number, body: ChefBody, before?: Point): ChefBody {
  const s = newMatch({ level });
  afterMoveStep(s.level, s.env, s.startsAtTick + t, before ?? { x: body.x, y: body.y }, body);
  return body;
}

function overlaps(b: Point, world: CollisionWorld): boolean {
  for (let ty = Math.floor(b.y - CHEF); ty <= Math.floor(b.y + CHEF); ty++) {
    for (let tx = Math.floor(b.x - CHEF); tx <= Math.floor(b.x + CHEF); tx++) {
      if (!isSolid(world, tx, ty)) continue;
      const near = {
        x: Math.min(Math.max(b.x, tx), tx + 1),
        y: Math.min(Math.max(b.y, ty), ty + 1),
      };
      if (dist(b, near) < CHEF - 1e-9) return true;
    }
  }
  return false;
}

function bodyOf(s: MatchState, slot: Slot): ChefBody {
  const p = getPlayer(s, slot);
  if (p === null) throw new Error(`no player in slot ${slot}`);
  return p.body;
}

function walkersNow(s: MatchState): WalkerAt[] {
  const env = s.env.find((e) => e.id === "walkers");
  if (env?.id !== "walkers") throw new Error("no walkers");
  return walkersAt(s.level, env.def, s.tick - env.sinceTick);
}

describe("walkersAt", () => {
  const corner = route(
    [
      [0, 3],
      [4, 3],
      [4, 0],
    ],
    { everySeconds: 4, offsetSeconds: 2, looks: ["shopper", "porter"] },
  );
  const def: WalkersDef = { id: "walkers", routes: [corner] };
  const at = (t: number, d = def): WalkerAt[] => walkersAt(loadLevel(street(FIELD, []), 2), d, t);

  it("starts at the first tile's centre, turns at the corner and ends at the last tile", () => {
    const first = { route: 0, n: 0, look: "shopper" };
    expect(at(0)).toEqual([]);
    expect(at(119)).toEqual([]);
    expect(at(120)).toEqual([{ ...first, x: 0.5, y: 3.5, hx: 1, hy: 0, walked: 0 }]);
    expect(at(180)).toEqual([{ ...first, x: 2, y: 3.5, hx: 1, hy: 0, walked: 1.5 }]);
    expect(at(280)).toEqual([{ ...first, x: 4.5, y: 3.5, hx: 0, hy: -1, walked: 4 }]);
    expect(at(340)).toEqual([{ ...first, x: 4.5, y: 2, hx: 0, hy: -1, walked: 5.5 }]);
    expect(at(400)[0]).toEqual({ ...first, x: 4.5, y: 0.5, hx: 0, hy: -1, walked: 7 });
    expect(at(401).map((w) => w.n)).toEqual([1]);
  });

  it("goes by route, then by number, and the looks take turns", () => {
    const two: WalkersDef = {
      id: "walkers",
      routes: [
        corner,
        route(
          [
            [8, 5],
            [0, 5],
          ],
          { speed: 1, everySeconds: 3 },
        ),
      ],
    };
    expect(at(360, two).map((w) => [w.route, w.n, w.look, w.walked])).toEqual([
      [0, 0, "shopper", 6],
      [0, 1, "porter", 0],
      [1, 0, "shopper", 6],
      [1, 1, "shopper", 3],
      [1, 2, "shopper", 0],
    ]);
    expect(at(360, two)[2]).toMatchObject({ x: 2.5, y: 5.5, hx: -1, hy: 0 });
  });

  it("has each walker for exactly the ticks of its way, however late in the match", () => {
    for (const n of [0, 7, 74]) {
      const start = 120 + n * 240;
      expect(at(start - 1).some((w) => w.n === n)).toBe(false);
      expect(at(start).some((w) => w.n === n && w.walked === 0)).toBe(true);
      expect(at(start + 280).some((w) => w.n === n)).toBe(true);
      expect(at(start + 281).some((w) => w.n === n)).toBe(false);
    }
  });
});

describe("the push", () => {
  const level = street(FIELD, [EAST]);
  const ahead = 0.5;
  const aside = Math.sqrt(R * R - ahead * ahead);

  it.each([
    ["dead ahead: to the side (-hy, hx)", [4.5, 3.5], [4.5, 3.5 + PUSH]],
    ["ahead, already on the other side: further that way", [4.5, 3.4], [4.5, 3.4 - PUSH]],
    ["ahead and nearly round it: just as far as the edge", [4.5, 3.85], [4.5, 3.5 + aside]],
    ["beside it: straight away", [4, 3.9], [4, 3.9 + PUSH]],
    ["behind it: back", [3.6, 3.5], [3.6 - PUSH, 3.5]],
    ["behind and nearly free: just as far as the edge", [3.4, 3.5], [4 - R, 3.5]],
    ["on the very same spot: straight behind it", [4, 3.5], [4 - PUSH, 3.5]],
    ["at the edge: nothing", [4.65, 3.5], [4.65, 3.5]],
    ["far away: nothing", [6, 3.5], [6, 3.5]],
  ])("%s", (_name, [x = 0, y = 0], [toX = 0, toY = 0]) => {
    const b = pushed(level, AT_FOUR, chef(x, y));
    expect(b.x).toBeCloseTo(toX, 9);
    expect(b.y).toBeCloseTo(toY, 9);
  });

  it("leaves speed, facing and dash alone", () => {
    const over = { vx: 1.5, vy: -2, facing: 77, dashTicks: 3, dashCooldownTicks: 9 };
    expect(pushed(level, AT_FOUR, chef(4.5, 3.5, over))).toMatchObject(over);
  });

  it("applies two walkers one after the other", () => {
    const both = street(FIELD, [
      EAST,
      route([
        [8, 3],
        [0, 3],
      ]),
    ]);
    // After 140 ticks they stand at (4, 3.5) and (5, 3.5), and the chef between them.
    const b = pushed(both, AT_FOUR, chef(4.5, 3.5));
    expect(b.x).toBeCloseTo(4.5, 9);
    expect(b.y).toBeCloseTo(3.5 + 2 * PUSH, 9);
  });

  it("puts a chef whom the first walker pushes towards the second back to where they stood", () => {
    const crossing = street(FIELD, [
      EAST,
      route(
        [
          [4, 6],
          [4, 0],
        ],
        { offsetSeconds: 1 },
      ),
    ]);
    // After 140 ticks they stand at (4, 3.5), going east, and at (4.5, 4.5), going north. The first
    // pushes the chef 0.12 down, from 0.67 to 0.57 of the second, whose own push of 0.12 to the west
    // reaches only 0.64: still closer than 0.65 and than before.
    const b = pushed(crossing, AT_FOUR, chef(4.2, 3.9, { vx: 1, facing: 77 }));
    expect(b).toEqual(chef(4.2, 3.9, { facing: 77 }));
    const [first, second] = crossing.environment.flatMap((m) =>
      m.id === "walkers" ? m.routes : [],
    );
    if (first === undefined || second === undefined) throw new Error("no routes");
    // Each walker alone moves the chef, or leaves them alone.
    expect(pushed(street(FIELD, [first]), AT_FOUR, chef(4.2, 3.9)).y).toBeCloseTo(3.9 + PUSH, 9);
    expect(pushed(street(FIELD, [second]), AT_FOUR, chef(4.2, 3.9))).toEqual(chef(4.2, 3.9));
  });

  const cars: CarsDef = {
    id: "cars",
    lanes: [
      { axis: "x", at: 4, direction: 1, everySeconds: 90, offsetSeconds: 50, vehicle: "van" },
    ],
  };
  const withRows = (from: number, rows: string[]): string[] =>
    FIELD.map((row, y) => rows[y - from] ?? row);

  it("takes the other side when the first is a wall, and when it is road", () => {
    const wall = street(withRows(4, ["#...#...#"]), [EAST]);
    expect(pushed(wall, AT_FOUR, chef(4.5, 3.5)).y).toBeCloseTo(3.5 - PUSH, 9);
    const road = street(withRows(4, ["H:::::::H"]), [EAST], [cars]);
    expect(pushed(road, AT_FOUR, chef(4.5, 3.5)).y).toBeCloseTo(3.5 - PUSH, 9);
  });

  it("takes a chef who stands on the road's side over the walker's line, away from the road", () => {
    const road = street(
      withRows(2, ["H:::::::H"]),
      [EAST],
      [{ ...cars, lanes: cars.lanes.map((l) => ({ ...l, at: 2 })) }],
    );
    // Closer to the walker than before, but by the push alone, so step 5 lets it stand.
    expect(pushed(road, AT_FOUR, chef(4.4, 3.2)).y).toBeCloseTo(3.2 + PUSH, 9);
  });

  it("pushes from road to road: only a chef who is off the road is kept off it", () => {
    const road = street(withRows(3, ["H:::::::H", "H:::::::H"]), [EAST], [cars]);
    expect(pushed(road, AT_FOUR, chef(4.5, 3.5)).y).toBeCloseTo(3.5 + PUSH, 9);
  });

  it("does not push when neither side is free: a wall and a road", () => {
    const shut = street(withRows(2, ["#...#...#", "H.......H", "H:::::::H"]), [EAST], [cars]);
    expect(pushed(shut, AT_FOUR, chef(4.5, 3.5))).toEqual(chef(4.5, 3.5));
  });

  it("puts a chef who walked into the walker back to where they stood, at rest", () => {
    const lane = street(LANE, [EAST]);
    const from = { x: 4.7, y: 3.5 };
    const over = { vx: -11, dashTicks: 4, dashCooldownTicks: 30, facing: 128 };
    expect(pushed(lane, AT_FOUR, chef(4.52, 3.5, over), from)).toEqual(
      chef(from.x, from.y, { ...over, vx: 0 }),
    );
  });

  it("does not stop a chef who follows a walker", () => {
    // Pushed back to exactly the edge: rounding must not count as "still closer".
    for (let i = 0; i < 200; i++) {
      const y = 3.2 + i * 0.003;
      const from = { x: 4 - Math.sqrt(R * R - (y - 3.5) * (y - 3.5)) - 0.023, y };
      const b = pushed(level, AT_FOUR, chef(from.x + 0.07, y, { vx: 4.2 }), from);
      expect(b.vx).toBe(4.2);
      expect(dist(b, { x: 4, y: 3.5 })).toBeCloseTo(R, 9);
    }
  });
});

describe("a lane one tile wide", () => {
  /** Walker 0 enters at once; the chef of slot 0 stands in the lane at x. */
  function inLane(x: number): MatchState {
    const s = newMatch({ level: street(LANE, [{ ...EAST, speed: 1.4 }]) });
    startPlaying(s);
    placeChef(s, 0, x, 3.5, 128);
    return s;
  }

  it.each([
    ["stands still", {}],
    ["walks against the walker", { mx: -1 }],
    ["dashes against the walker", { mx: -1, dash: true as const }],
  ])("a chef who %s holds the place, and the walker gets past within 1.5 s", (_name, fields) => {
    const s = inLane(4.5);
    let touching = 0;
    let past = false;
    for (let i = 0; i < 400 && !past; i++) {
      const was = bodyOf(s, 0).x;
      feed(s, 0, fields);
      tickMatch(s, TICK_DT);
      const b = bodyOf(s, 0);
      const w = walkersNow(s)[0];
      if (w === undefined) throw new Error("no walker");
      if (dist(b, w) < R - 1e-6 || touching > 0) touching += 1;
      if (touching > 0 && w.x < b.x) expect(b.x).toBeCloseTo(was, 9);
      past = w.x > b.x && dist(b, w) >= R - 1e-6;
    }
    expect(past).toBe(true);
    expect(touching).toBeGreaterThan(20);
    expect(touching).toBeLessThanOrEqual(90);
  });

  it.each([
    ["walking", {}],
    ["dashing", { dash: true as const }],
  ])("nobody gets through a walker from behind by %s", (_name, fields) => {
    const s = inLane(1.5);
    runTicks(s, 120); // the walker is 2.8 tiles in
    for (let i = 0; i < 200; i++) {
      feed(s, 0, { mx: 1, ...fields });
      tickMatch(s, TICK_DT);
      const w = walkersNow(s)[0];
      if (w === undefined) break;
      expect(w.x - bodyOf(s, 0).x).toBeGreaterThanOrEqual(R - 1e-6);
    }
    expect(bodyOf(s, 0).x).toBeGreaterThan(4);
  });
});

describe("10,000 random pushes on the street", () => {
  it("never into a solid tile, and never a step into a walker", () => {
    const s = newMatch({ level: LEVEL_STREET, slots: [0, 1, 2, 3] });
    const def = LEVEL_STREET.environment.find((m) => m.id === "walkers");
    if (def === undefined) throw new Error("no walkers");
    const { world } = s.level;
    const rng = createRng(12);
    let cases = 0;
    let touched = 0;
    let twice = 0; // pushes after a second input
    for (let tries = 0; cases < 10_000 && tries < 100_000; tries++) {
      const t = rng.int(3600);
      const people = walkersAt(s.level, def, t);
      const near = people[rng.int(Math.max(1, people.length))];
      if (near === undefined) continue;
      const b = chef(near.x + rng.next() * 2 - 1, near.y + rng.next() * 2 - 1);
      if (!isWalkableTile(s.level, Math.floor(b.x), Math.floor(b.y))) continue;
      resolveTileCollision(b, world);
      if (overlaps(b, world)) continue;
      const move = toMoveInput({
        mx: rng.next() * 2 - 1,
        my: rng.next() * 2 - 1,
        ...(rng.next() < 0.5 ? { dash: true as const } : {}),
      });
      cases += 1;
      // One tick as on the server: a push after each of 0 to 2 inputs, and one without an input.
      const inputs = rng.int(3);
      for (let i = 0; i < Math.max(1, inputs); i++) {
        const before = { x: b.x, y: b.y };
        if (inputs > 0) stepMovement(b, move, world, TICK_DT);
        const moved = { x: b.x, y: b.y };
        afterMoveStep(s.level, s.env, s.startsAtTick + t, before, b);
        if (dist(moved, b) > 1e-9) touched += 1;
        if (i > 0 && dist(moved, b) > 1e-9) twice += 1;
        expect(overlaps(b, world), `case ${cases}`).toBe(false);
        expect(isWalkableTile(s.level, Math.floor(b.x), Math.floor(b.y))).toBe(true);
        const close = people.filter((w) => dist(before, w) < 1.2);
        for (const w of close.length === 1 ? close : []) {
          if (dist(moved, w) >= dist(before, w)) continue; // closer by the push alone: over to the other side
          expect(dist(b, w), `case ${cases}`).toBeGreaterThanOrEqual(
            Math.min(R, dist(before, w)) - 1e-6,
          );
        }
      }
    }
    expect(cases).toBe(10_000);
    expect(touched).toBeGreaterThan(2000);
    expect(twice).toBeGreaterThan(500);
  });
});

describe("no walker pushes a chef onto the road", () => {
  /** Walkers on the pavements of rows 2 and 4, the road between them; `edge` is what lies behind each pavement. */
  const beside = (edge: string, east: boolean): LevelDef => {
    const row = (y: number): [number, number][] => (east ? [[0, y], [10, y]] : [[10, y], [0, y]]); // prettier-ignore
    const grid = [
      "###########", // y 0
      edge, // y 1
      "H.........H", // y 2
      "H:::::::::H", // y 3
      "H.........H", // y 4
      edge, // y 5
      "#1234.....#", // y 6
      "###########", // y 7
    ];
    const lane = { axis: "x", at: 3, direction: 1, vehicle: "van" } as const;
    return street(
      grid,
      [route(row(2), { everySeconds: 3 }), route(row(4), { everySeconds: 4 })],
      [{ id: "cars", lanes: [{ ...lane, everySeconds: 10, offsetSeconds: 6 }] }],
    );
  };

  it.each([
    ["the street", LEVEL_STREET],
    ["two pavements, walkers going east", beside("#.........#", true)],
    ["two pavements, walkers going west", beside("#.........#", false)],
    ["pavements with a wall behind them, going east", beside("###########", true)],
    ["pavements with a wall behind them, going west", beside("###########", false)],
    ["pavements with gaps in the wall", beside("##.##.##.##", true)],
  ])("%s", (_name, level) => {
    const r = pushedOntoRoad(level, 3000, 12);
    expect(r.cases).toBe(3000);
    expect(r.pushed).toBeGreaterThan(500);
    expect(r.onRoad.length, r.onRoad.slice(0, 3).join("\n")).toBe(0);
  });
});

describe("in a match", () => {
  it("the client's prediction puts the chef where the server does, tick by tick", () => {
    const s = newMatch({ level: LEVEL_STREET, slots: [0] }); // alone: the client does not predict chef pushes
    startPlaying(s);
    placeChef(s, 0, 5.5, 3.5, 0);
    const mine = { ...bodyOf(s, 0) };
    const level = loadLevel(LEVEL_STREET, 1);
    const snaps = envSnaps(s);
    const rng = createRng(3);
    let pushes = 0;
    let input = { mx: 0, my: 0 };
    for (let i = 0; i < 3000; i++) {
      // To and fro round the walkers' row, never onto the road.
      if (i % 20 === 0) input = { mx: rng.int(3) - 1, my: rng.int(3) - 1 };
      if (mine.y > 4.4) input = { mx: 0, my: -1 };
      feed(s, 0, input);
      tickMatch(s, TICK_DT);
      const before = { x: mine.x, y: mine.y };
      predictEnvStep(level, snaps, s.tick, mine);
      stepMovement(mine, toMoveInput(input), level.world, TICK_DT);
      const moved = { x: mine.x, y: mine.y };
      predictAfterMove(level, snaps, s.tick, before, mine);
      if (moved.x !== mine.x || moved.y !== mine.y) pushes += 1;
      if (getPlayer(s, 0)?.outUntilTick !== null) throw new Error("the chef went onto the road");
      expect(mine).toEqual(bodyOf(s, 0));
    }
    expect(pushes).toBeGreaterThan(50);
  });

  it("pushes a disconnected chef, but nobody before play or while they are out", () => {
    const level = street(FIELD, [EAST]);
    const s = newMatch({ level });
    placeChef(s, 0, 0.9, 3.5, 0);
    runTicks(s, s.startsAtTick - 1);
    expect(bodyOf(s, 0)).toMatchObject({ x: 0.9, y: 3.5 });

    placeChef(s, 0, 4.5, 3.5, 0);
    placeChef(s, 1, 6.5, 3.5, 0);
    const out = getPlayer(s, 1);
    if (out === null) throw new Error("no player");
    out.outUntilTick = 10_000;
    setPlayerConnected(s, 0, false);
    runTicks(s, 1 + 280);
    expect(dist(bodyOf(s, 0), { x: 4.5, y: 3.5 })).toBeGreaterThan(0.3);
    expect(bodyOf(s, 1)).toMatchObject({ x: 6.5, y: 3.5 });
  });
});
