import { getLevel } from "@kc/game-content";
import {
  isWalkableTile,
  loadLevel,
  predictAfterMove,
  stepMovement,
  TICK_DT,
  toMoveInput,
  type ChefBody,
} from "@kc/game-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EnvSnap, InputMsg } from "../net/protocol";
import {
  afterMoveInWorld,
  bodyFromOwnSnap,
  copyBody,
  applyEnvToWorld,
  createPredictionWorld,
  facingRadians,
  stepBody,
} from "./coreAdapter";
import { LEVEL_QUIET_VOLCANO, LEVEL_STREET } from "./testing/levels";

function makeWorld() {
  return createPredictionWorld(loadLevel(getLevel("starter-kitchen"), 2));
}

function spawnBody(): ChefBody {
  return { x: 2.5, y: 2.5, vx: 0, vy: 0, facing: 64, dashTicks: 0, dashCooldownTicks: 0 };
}

describe("createPredictionWorld", () => {
  it("keeps the level and uses the level's own collision world", () => {
    const level = loadLevel(getLevel("starter-kitchen"), 2);
    const pw = createPredictionWorld(level);
    expect(pw.level).toBe(level);
    expect(pw.world).toBe(level.world);
  });
});

describe("stepBody", () => {
  it("is exactly stepMovement(body, toMoveInput(msg), world, TICK_DT)", () => {
    const pw = makeWorld();
    const msgs: InputMsg[] = [
      { seq: 1, mx: 1, my: 1, prep: false },
      { seq: 2, mx: 1, my: 1, prep: false, dash: true },
      { seq: 3, mx: 0, my: -1, prep: true },
      { seq: 4, mx: -1, my: 0, prep: false },
      { seq: 5, mx: 0, my: 0, prep: false },
    ];
    const a = spawnBody();
    const b = spawnBody();
    for (let i = 0; i < 60; i++) {
      for (const msg of msgs) {
        stepBody(a, msg, pw);
        stepMovement(b, toMoveInput(msg), pw.level.world, TICK_DT);
        expect(a).toEqual(b);
      }
    }
  });

  it("clamps a diagonal move to length 1, as the server does", () => {
    const pw = makeWorld();
    const body = spawnBody();
    for (let i = 0; i < 30; i++) stepBody(body, { seq: i + 1, mx: 1, my: 1, prep: false }, pw);
    expect(Math.hypot(body.vx, body.vy)).toBeCloseTo(4.2, 12);
  });
});

describe("bodyFromOwnSnap", () => {
  it("converts centi-tiles to tiles and copies the dash timers", () => {
    expect(
      bodyFromOwnSnap({
        slot: 0,
        x: 250,
        y: 375,
        facing: 64,
        flags: 0,
        vx: -420,
        vy: 3,
        dashT: 3,
        dashCd: 20,
      }),
    ).toEqual({
      x: 2.5,
      y: 3.75,
      vx: -4.2,
      vy: 0.03,
      facing: 64,
      dashTicks: 3,
      dashCooldownTicks: 20,
    });
  });

  it("reads missing own fields as 0", () => {
    expect(bodyFromOwnSnap({ slot: 1, x: 100, y: 200, facing: 7, flags: 0 })).toEqual({
      x: 1,
      y: 2,
      vx: 0,
      vy: 0,
      facing: 7,
      dashTicks: 0,
      dashCooldownTicks: 0,
    });
  });
});

describe("copyBody", () => {
  it("copies every field without aliasing", () => {
    const from: ChefBody = {
      x: 1.25,
      y: 2.5,
      vx: -3,
      vy: 0.5,
      facing: 200,
      dashTicks: 4,
      dashCooldownTicks: 31,
    };
    const to = spawnBody();
    copyBody(from, to);
    expect(to).toEqual(from);
    expect(to).not.toBe(from);
    to.x = 9;
    expect(from.x).toBe(1.25);
  });
});

describe("facingRadians", () => {
  it("is byte · 2π / 256", () => {
    expect(facingRadians(0)).toBe(0);
    expect(facingRadians(64)).toBeCloseTo(Math.PI / 2, 15);
    expect(facingRadians(128)).toBeCloseTo(Math.PI, 15);
    expect(facingRadians(192)).toBeCloseTo((3 * Math.PI) / 2, 15);
    expect(facingRadians(7)).toBeCloseTo((7 * 2 * Math.PI) / 256, 15);
  });
});

function plankWorld() {
  return createPredictionWorld(loadLevel(getLevel("floating-restaurant"), 2));
}
/** since 0, extended 600 ticks (10 s), retracted 480 (8 s). */
const EXTENDED_AT_0 = [{ id: "gangplank", phase: 0, since: 0 }];

describe("afterMoveInWorld", () => {
  afterEach(() => vi.restoreAllMocks());
  const env: EnvSnap[] = [
    { id: "walkers", phase: 0, since: 0 },
    { id: "cars", phase: 0, since: 0 },
  ];
  /** The first porter of the street is at about (8.5, 8.5) and walks west. */
  const AT = 240 + Math.round((3 / 1.4) * 60);
  const beside = (): ChefBody => ({ ...spawnBody(), x: 8.1, y: 8.7 });

  it("pushes the chef exactly as predictAfterMove does", () => {
    const pw = createPredictionWorld(loadLevel(LEVEL_STREET, 2));
    const a = beside();
    const b = beside();
    afterMoveInWorld(pw, env, AT, beside(), a);
    predictAfterMove(loadLevel(LEVEL_STREET, 2), env, AT, beside(), b);
    expect(a).toEqual(b);
    expect(a.y).toBeGreaterThan(8.7);
  });

  it("skips a bad snapshot with a warning and still applies the good ones", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const pw = createPredictionWorld(loadLevel(LEVEL_STREET, 2));
    const body = beside();
    const bad = [{ id: "walkers", phase: 3, since: 0 }, ...env];
    afterMoveInWorld(pw, bad, AT, beside(), body);
    afterMoveInWorld(pw, bad, AT, beside(), body);
    expect(body.y).toBeGreaterThan(8.7);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe("applyEnvToWorld", () => {
  afterEach(() => vi.restoreAllMocks());

  it("sets the plank tiles walkable inside the extended phase and solid inside the retracted", () => {
    const pw = plankWorld();
    const tiles = pw.level.dynamicTiles;
    expect(tiles.length).toBeGreaterThan(0);
    const solid = (): boolean[] => tiles.map((d) => !isWalkableTile(pw.level, d.pos.x, d.pos.y));
    applyEnvToWorld(pw, EXTENDED_AT_0, 599, spawnBody());
    expect(solid().every((s) => !s)).toBe(true);
    applyEnvToWorld(pw, EXTENDED_AT_0, 600, spawnBody());
    expect(solid().every((s) => s)).toBe(true);
    applyEnvToWorld(pw, EXTENDED_AT_0, 1080, spawnBody());
    expect(solid().every((s) => !s)).toBe(true);
  });

  it("moves a chef standing on the plank at a retract to the west deck tile, at rest", () => {
    const pw = plankWorld();
    const plank = pw.level.dynamicTiles[0]!.pos;
    const body: ChefBody = {
      x: plank.x + 0.5,
      y: plank.y + 0.5,
      vx: 3,
      vy: 1,
      facing: 64,
      dashTicks: 0,
      dashCooldownTicks: 0,
    };
    applyEnvToWorld(pw, EXTENDED_AT_0, 599, body);
    expect([body.x, body.vx]).toEqual([plank.x + 0.5, 3]);
    applyEnvToWorld(pw, EXTENDED_AT_0, 600, body);
    expect(Math.floor(body.x)).toBeLessThan(plank.x);
    expect(Math.floor(body.y)).toBe(plank.y);
    expect([body.vx, body.vy]).toEqual([0, 0]);
  });

  it("settles a body only on the flip tick, not on every retracted tick", () => {
    const pw = plankWorld();
    const plank = pw.level.dynamicTiles[0]!.pos;
    const body: ChefBody = {
      x: plank.x + 0.5,
      y: plank.y + 0.5,
      vx: 3,
      vy: 1,
      facing: 64,
      dashTicks: 0,
      dashCooldownTicks: 0,
    };
    applyEnvToWorld(pw, EXTENDED_AT_0, 700, body);
    expect([body.x, body.vx]).toEqual([plank.x + 0.5, 3]);
  });

  it("skips a bad snapshot, warns once per distinct problem and still applies the good ones", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const pw = plankWorld();
    const t = pw.level.dynamicTiles[0]!.pos;
    const bad = [
      { id: "tide", phase: 0, since: 0 },
      { id: "gangplank", phase: 7, since: 0 },
      { id: "gangplank", phase: 0, since: 0 },
    ];
    expect(() => applyEnvToWorld(pw, bad, 700, spawnBody())).not.toThrow();
    expect(() => applyEnvToWorld(pw, bad, 701, spawnBody())).not.toThrow();
    expect(isWalkableTile(pw.level, t.x, t.y)).toBe(false); // the good snap: retracted at 700
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it("survives malformed embers and fires, before and after a move, with one warning", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const pw = createPredictionWorld(loadLevel(LEVEL_QUIET_VOLCANO, 2));
    const body = spawnBody();
    const bad = [
      { id: "eruption", phase: 2, since: 0, embers: 5, fires: [[99, 99, 0]] },
    ] as unknown as EnvSnap[];
    for (let t = 1; t < 20; t++) {
      applyEnvToWorld(pw, bad, t, body);
      afterMoveInWorld(pw, bad, t, spawnBody(), body);
    }
    expect(body).toEqual(spawnBody());
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("does not throw on a level without a gangplank", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const pw = makeWorld();
    expect(() => applyEnvToWorld(pw, EXTENDED_AT_0, 10, spawnBody())).not.toThrow();
  });
});
