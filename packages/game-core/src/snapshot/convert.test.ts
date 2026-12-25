import { PLAYER_FLAG } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { createItem } from "../items";
import { getPlayer, type MatchState, type PlayerState, type Slot } from "../match";
import { useFixtureContent } from "../testing/content";
import { give, ingredientInit, putIn, putOn, putOnFloor } from "../testing/items";
import { newMatch } from "../testing/match";
import { itemToSnap, orderToSnap, playerToSnap, stationToSnap } from "./convert";

useFixtureContent();

// LEVEL_KITCHEN stations used here: 7 plate stack, 8 bowl stack, 10 counter, 12 pot stove (item 1),
// 16 pan stove (item 2), 20 sink, 21 dirty return.

function player(s: MatchState, slot: Slot): PlayerState {
  const p = getPlayer(s, slot);
  if (p === null) throw new Error(`no player ${slot}`);
  return p;
}

function station(s: MatchState, id: number) {
  const st = s.level.stations[id - 1];
  if (st === undefined) throw new Error(`no station ${id}`);
  return st;
}

describe("playerToSnap", () => {
  it("rounds positions to centi-tiles and copies the facing", () => {
    const s = newMatch();
    const p = player(s, 0);
    p.body.x = 2.345;
    p.body.y = 3.004;
    p.body.facing = 200;
    expect(playerToSnap(s, p, false)).toEqual({
      slot: 0,
      x: 235,
      y: 300,
      facing: 200,
      flags: PLAYER_FLAG.connected,
    });
  });

  it.each([
    { vx: 0, vy: 0, moving: false },
    { vx: 0.06, vy: 0.07, moving: false }, // |v| ≈ 0.092
    { vx: 0.06, vy: 0.08, moving: true }, // |v| = 0.1 exactly (≥ 0.1 is moving)
    { vx: 0.1, vy: 0, moving: true },
    { vx: 0, vy: -0.0999, moving: false },
    { vx: -4, vy: 3, moving: true },
  ])("velocity ($vx, $vy) → moving $moving", ({ vx, vy, moving }) => {
    const s = newMatch();
    const p = player(s, 0);
    p.body.vx = vx;
    p.body.vy = vy;
    expect((playerToSnap(s, p, false).flags & PLAYER_FLAG.moving) !== 0).toBe(moving);
  });

  it("sets the dashing, chopping, washing, spraying and connected bits", () => {
    const s = newMatch();
    const p = player(s, 1);
    const flags = (): number => playerToSnap(s, p, false).flags;
    expect(flags()).toBe(PLAYER_FLAG.connected);
    p.connected = false;
    expect(flags()).toBe(0);
    p.body.dashTicks = 3;
    expect(flags()).toBe(PLAYER_FLAG.dashing);
    p.body.dashTicks = 0;
    p.activity.chopping = true;
    expect(flags()).toBe(PLAYER_FLAG.chopping);
    p.activity.chopping = false;
    p.activity.washing = true;
    expect(flags()).toBe(PLAYER_FLAG.washing);
    p.activity.washing = false;
    p.activity.spraying = true;
    expect(flags()).toBe(PLAYER_FLAG.spraying);
    p.connected = true;
    p.body.dashTicks = 1;
    p.body.vx = 6;
    p.activity.chopping = true;
    p.activity.washing = true;
    expect(flags()).toBe(0b111111);
  });

  it("the own entry adds vx, vy, dashT and dashCd and rounds nothing; another player's does not", () => {
    const s = newMatch();
    const p = player(s, 0);
    p.body.x = 1.50390625;
    p.body.y = 2.5;
    p.body.vx = 2.34375;
    p.body.vy = -1.00390625;
    p.body.facing = 64;
    p.body.dashTicks = 7;
    p.body.dashCooldownTicks = 30;
    const own = playerToSnap(s, p, true);
    expect(own).toEqual({
      slot: 0,
      x: 150.390625,
      y: 250,
      facing: 64,
      flags: PLAYER_FLAG.moving | PLAYER_FLAG.dashing | PLAYER_FLAG.connected,
      vx: 234.375,
      vy: -100.390625,
      dashT: 7,
      dashCd: 30,
    });
    expect(Object.keys(own)).toEqual([
      "slot",
      "x",
      "y",
      "facing",
      "flags",
      "vx",
      "vy",
      "dashT",
      "dashCd",
    ]);
    const other = playerToSnap(s, p, false);
    expect(Object.keys(other)).toEqual(["slot", "x", "y", "facing", "flags"]);
    expect(other).toMatchObject({ x: 150, y: 250 });
  });

  it("omits own fields that are 0, and never yields -0", () => {
    const s = newMatch();
    const p = player(s, 0);
    p.body.vx = -0;
    p.body.vy = 0.5;
    const own = playerToSnap(s, p, true);
    expect(own).toEqual({
      slot: 0,
      x: 150,
      y: 250,
      facing: 64,
      flags: PLAYER_FLAG.moving | PLAYER_FLAG.connected,
      vy: 50,
    });
    expect("vx" in own).toBe(false);
    p.body.x = -0.001; // rounds to -0
    expect(Object.is(playerToSnap(s, p, false).x, 0)).toBe(true);
  });
});

describe("itemToSnap: locations", () => {
  it("held → { t: held, slot }", () => {
    const s = newMatch();
    const item = give(s, 1, ingredientInit("rice"));
    expect(itemToSnap(s, item)).toEqual({
      id: 5,
      def: "rice",
      state: "raw",
      loc: { t: "held", slot: 1 },
    });
  });

  it("onStation → { t: station, id }", () => {
    const s = newMatch();
    const item = s.items.get(1);
    if (item === undefined) throw new Error("no pot");
    expect(itemToSnap(s, item)).toEqual({ id: 1, def: "pot", loc: { t: "station", id: 12 } });
  });

  it("inContainer → { t: in, item, index } with index = the position in the parent", () => {
    const s = newMatch();
    const a = putIn(s, 1, ingredientInit("rice"));
    const b = putIn(s, 1, ingredientInit("carrot", "chopped"));
    expect(itemToSnap(s, a).loc).toEqual({ t: "in", item: 1, index: 0 });
    expect(itemToSnap(s, b).loc).toEqual({ t: "in", item: 1, index: 1 });
  });

  it("onFloor (3, 4) → { t: floor, x: 350, y: 450 }", () => {
    const s = newMatch();
    const item = putOnFloor(s, 3, 4, ingredientInit("egg"));
    expect(itemToSnap(s, item).loc).toEqual({ t: "floor", x: 350, y: 450 });
  });

  it("flying with dir (1, 0) → dx 800, positions in centi-tiles", () => {
    const s = newMatch();
    const item = createItem(s, {
      ...ingredientInit("egg"),
      loc: {
        kind: "flying",
        x: 3.456,
        y: 2.5,
        dirX: 1,
        dirY: 0,
        travelled: 1,
        thrower: 0,
      },
    });
    expect(itemToSnap(s, item).loc).toEqual({ t: "fly", x: 346, y: 250, dx: 800, dy: 0 });
  });

  it("flying diagonally rounds dx and dy and never yields -0", () => {
    const s = newMatch();
    const item = createItem(s, {
      ...ingredientInit("egg"),
      loc: {
        kind: "flying",
        x: 3.5,
        y: 2.5,
        dirX: -Math.SQRT1_2,
        dirY: -0.00001,
        travelled: 0,
        thrower: 0,
      },
    });
    const loc = itemToSnap(s, item).loc;
    expect(loc).toEqual({ t: "fly", x: 350, y: 250, dx: -566, dy: 0 });
    if (loc.t !== "fly") throw new Error("not flying");
    expect(Object.is(loc.dy, 0)).toBe(true);
  });
});

describe("itemToSnap: fields", () => {
  it("a carrot chopping with progressTicks 45 (of 90) → progress 50; 0 → no progress field", () => {
    const s = newMatch();
    const carrot = putOn(s, 10, ingredientInit("carrot"), {
      progressVia: "chop",
      progressTicks: 45,
    });
    expect(itemToSnap(s, carrot)).toEqual({
      id: 5,
      def: "carrot",
      state: "raw",
      progress: 50,
      loc: { t: "station", id: 10 },
    });
    carrot.progressTicks = 0;
    expect("progress" in itemToSnap(s, carrot)).toBe(false);
  });

  it("progress floors and is clamped to 100", () => {
    const s = newMatch();
    // chopped carrot boiling: 6 s = 360 ticks
    const carrot = putIn(s, 1, ingredientInit("carrot", "chopped"), {
      progressVia: "boil",
      progressTicks: 359,
    });
    expect(itemToSnap(s, carrot).progress).toBe(99);
    carrot.progressTicks = 500;
    expect(itemToSnap(s, carrot).progress).toBe(100);
  });

  it("method is set when non-null, kept with state", () => {
    const s = newMatch();
    const egg = putIn(s, 2, ingredientInit("egg", "cooked"), { method: "fry" });
    expect(itemToSnap(s, egg)).toEqual({
      id: 5,
      def: "egg",
      state: "cooked",
      method: "fry",
      loc: { t: "in", item: 2, index: 0 },
    });
  });

  it("a pan with burnTicks 240 → burn 50; with 900 → burn 100", () => {
    const s = newMatch();
    const pan = s.items.get(2);
    if (pan === undefined) throw new Error("no pan");
    pan.burnTicks = 240;
    expect(itemToSnap(s, pan)).toEqual({
      id: 2,
      def: "pan",
      burn: 50,
      loc: { t: "station", id: 16 },
    });
    pan.burnTicks = 900;
    expect(itemToSnap(s, pan).burn).toBe(100);
    pan.burnTicks = 0;
    expect("burn" in itemToSnap(s, pan)).toBe(false);
  });

  it("a dirty stack carries stack", () => {
    const s = newMatch();
    const stack = createItem(s, {
      kind: "dirty-stack",
      def: "dirty-stack",
      dirty: { plates: 2, bowls: 1 },
      loc: { kind: "held", slot: 0 },
    });
    expect(itemToSnap(s, stack)).toEqual({
      id: 5,
      def: "dirty-stack",
      stack: { plates: 2, bowls: 1 },
      loc: { t: "held", slot: 0 },
    });
  });

  it("creates the properties in the order of the wire interface", () => {
    const s = newMatch();
    const carrot = putIn(s, 1, ingredientInit("carrot", "chopped"), {
      method: "boil",
      progressVia: "boil",
      progressTicks: 10,
      burnTicks: 30,
    });
    expect(Object.keys(itemToSnap(s, carrot))).toEqual([
      "id",
      "def",
      "state",
      "method",
      "progress",
      "burn",
      "loc",
    ]);
  });
});

describe("stationToSnap", () => {
  it("a sink with workTicks 75 (of 150) → progress 50", () => {
    const s = newMatch();
    const sink = station(s, 20);
    sink.workTicks = 75;
    expect(stationToSnap(sink)).toEqual({ id: 20, progress: 50 });
    sink.workTicks = 0;
    sink.dirtyPlates = 2;
    sink.dirtyBowls = 1;
    expect(stationToSnap(sink)).toEqual({ id: 20, plates: 2, bowls: 1 });
  });

  it("a burning counter with sprayTicks 45 (of 90) → onFire true, progress 50", () => {
    const s = newMatch();
    const counter = station(s, 10);
    counter.fire = { spreadTicks: 100, sprayTicks: 45 };
    expect(stationToSnap(counter)).toEqual({ id: 10, onFire: true, progress: 50 });
    expect(Object.keys(stationToSnap(counter))).toEqual(["id", "onFire", "progress"]);
    counter.fire = { spreadTicks: 0, sprayTicks: 0 };
    expect(stationToSnap(counter)).toEqual({ id: 10, onFire: true });
    counter.fire = null;
    expect(stationToSnap(counter)).toEqual({ id: 10 });
  });

  it("a plate stack → plates; a bowl stack → bowls (the clean count)", () => {
    const s = newMatch();
    expect(stationToSnap(station(s, 7))).toEqual({ id: 7, plates: 3 });
    expect(stationToSnap(station(s, 8))).toEqual({ id: 8, bowls: 2 });
    station(s, 7).clean = 0;
    expect(stationToSnap(station(s, 7))).toEqual({ id: 7 });
  });

  it("a dish rack → plates and bowls (the washed dishes on it)", () => {
    const s = newMatch();
    const rack = station(s, 19);
    expect(stationToSnap(rack)).toEqual({ id: 19 });
    rack.rackPlates = 2;
    rack.rackBowls = 1;
    expect(stationToSnap(rack)).toEqual({ id: 19, plates: 2, bowls: 1 });
  });

  it("the last dish of a stack with food on it travels as an item on the stack station", () => {
    const s = newMatch();
    station(s, 7).clean = 0;
    const plate = putOn(s, 7, { kind: "container", def: "plate", home: 7 });
    expect(stationToSnap(station(s, 7))).toEqual({ id: 7 });
    expect(itemToSnap(s, plate)).toEqual({
      id: plate.id,
      def: "plate",
      loc: { t: "station", id: 7 },
    });
  });

  it("a dirty return → plates and bowls (the dirty counts)", () => {
    const s = newMatch();
    const ret = station(s, 21);
    ret.dirtyPlates = 1;
    ret.dirtyBowls = 4;
    expect(stationToSnap(ret)).toEqual({ id: 21, plates: 1, bowls: 4 });
    expect(Object.keys(stationToSnap(ret))).toEqual(["id", "plates", "bowls"]);
  });
});

describe("orderToSnap", () => {
  it("rounds timeLeft and duration to 0.1 s", () => {
    const s = newMatch();
    s.tick = 1000;
    const snap = orderToSnap(s, {
      id: 3,
      recipeId: "fried-rice",
      spawnTick: 900,
      durationTicks: 3987, // 66.45 s
      expiresAtTick: 4887, // 3887 ticks = 64.783 s
    });
    expect(snap).toEqual({ id: 3, recipeId: "fried-rice", timeLeft: 64.8, duration: 66.5 });
    expect(Object.keys(snap)).toEqual(["id", "recipeId", "timeLeft", "duration"]);
  });
});
