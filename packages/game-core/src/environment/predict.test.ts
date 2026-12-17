// The client's environment step (predictEnvStep) against the real server tick: a lone predicted
// body stepped with predictEnvStep + stepMovement must equal the server's chef, float for float, at
// every tick across a retract and an extend. LEVEL_WATER row 2 is `#1..=..2#`: the plank is (4, 2)
// (extended 600 ticks, retracted 480; it retracts at 781 and 1861 and extends at 1261).
import type { EnvSnap, InputMsg } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { tuning } from "../content";
import { loadLevel, type LevelRuntime } from "../level";
import { getPlayer, queueInput, tickMatch, type MatchState } from "../match";
import { isSolid, stepMovement, TICK_DT, toMoveInput, type ChefBody } from "../physics";
import { useFixtureContent } from "../testing/content";
import { LEVEL_WATER } from "../testing/fixtures";
import { newMatch, placeChef } from "../testing/match";
import { envSnaps } from "./snaps";
import { predictEnvStep } from "./mechanics";
import { settleChefsOffTiles } from "./settle";

useFixtureContent();

function chef(s: MatchState, slot: 0 | 1): ChefBody {
  const p = getPlayer(s, slot);
  if (p === null) throw new Error(`no player ${slot}`);
  return p.body;
}

/** A LEVEL_WATER match ticked to `tick`, with chef 1 parked at (5.5, 4.5), well away from row 2. */
function serverAt(tick: number): MatchState {
  const s = newMatch({ level: LEVEL_WATER });
  for (let t = 1; t <= tick; t++) tickMatch(s, TICK_DT);
  placeChef(s, 1, 5.5, 4.5, 64);
  return s;
}

/**
 * From the server state at its tick, puts chef 0 at `start` (plus `v`), copies it into a predicted
 * body on the client's own level, and runs both to `to` with `mx` every tick: the server through
 * queueInput + tickMatch, the client through predictEnvStep(snapshot at the start) + stepMovement.
 * Throws at the first tick where the bodies differ in any field.
 */
function race(
  s: MatchState,
  start: { x: number; y: number; vx?: number },
  mx: number,
  to: number,
): { server: ChefBody; client: ChefBody; flips: number[] } {
  placeChef(s, 0, start.x, start.y, 0);
  chef(s, 0).vx = start.vx ?? 0;
  const client = loadLevel(LEVEL_WATER, 2);
  const snaps: EnvSnap[] = envSnaps(s);
  const body: ChefBody = { ...chef(s, 0) };
  const flips: number[] = [];
  let seq = 0;
  for (let t = s.tick + 1; t <= to; t++) {
    const msg: InputMsg = { seq: ++seq, mx, my: 0, prep: false };
    queueInput(s, 0, msg);
    const wasSolid = isSolid(s.level.world, 4, 2);
    tickMatch(s, TICK_DT);
    if (isSolid(s.level.world, 4, 2) !== wasSolid) flips.push(t);
    predictEnvStep(client, snaps, t, body);
    stepMovement(body, toMoveInput(msg), client.world, TICK_DT);
    const server = chef(s, 0);
    for (const k of ["x", "y", "vx", "vy", "facing", "dashTicks", "dashCooldownTicks"] as const) {
      if (!Object.is(body[k], server[k])) {
        throw new Error(`tick ${t}: ${k} client ${body[k]} server ${server[k]}`);
      }
    }
    if (isSolid(client.world, 4, 2) !== isSolid(s.level.world, 4, 2)) {
      throw new Error(`tick ${t}: the plank differs`);
    }
  }
  return { server: chef(s, 0), client: body, flips };
}

describe("predictEnvStep agrees with the server tick", () => {
  it("a chef at rest on the plank: pushed off at 781, as on the server, through 1900", () => {
    const s = serverAt(770);
    const r = race(s, { x: 4.5, y: 2.5 }, 0, 1900);
    expect(r.flips).toEqual([781, 1261, 1861]);
    expect(r.client).toMatchObject({ x: 3.5, y: 2.5, vx: 0, vy: 0 });
  });

  it("a chef walking across the flip", () => {
    const s = serverAt(774);
    const r = race(s, { x: 4.1, y: 2.5 }, 1, 1900);
    expect(r.flips).toEqual([781, 1261, 1861]);
    expect(r.client.x).toBeCloseTo(8 - tuning().chefRadius, 9); // crossed after the extend
  });

  it("a chef on the deck overlapping the plank, walking away at walk speed (resolve, then move)", () => {
    const s = serverAt(780);
    const r = race(s, { x: 3.8, y: 2.5, vx: -tuning().walkSpeed }, -1, 1900);
    expect(r.flips).toEqual([781, 1261, 1861]);
    // At the flip the chef is pushed to 3.65 first and then walks 0.07 on (≈ 3.58); moving first
    // and resolving after would leave it at 3.65.
    const first = race(serverAt(780), { x: 3.8, y: 2.5, vx: -tuning().walkSpeed }, -1, 781);
    expect(first.client.x).toBeLessThan(3.6);
  });

  it("a chef pressing into the retracted plank through the extend tick", () => {
    const s = serverAt(1240);
    const r = race(s, { x: 3.65, y: 2.5 }, 1, 1900);
    expect(r.flips).toEqual([1261, 1861]);
    expect(r.client.x).toBeCloseTo(8 - tuning().chefRadius, 9);
  });

  it("a chef placed on a plank retracted for a while is left to tile collision, as on the server", () => {
    const s = serverAt(899);
    const r = race(s, { x: 4.5, y: 2.5 }, 0, 905);
    expect(r.flips).toEqual([]);
  });
});

describe("predictEnvStep", () => {
  const SNAP_RETRACTED: EnvSnap[] = [{ id: "gangplank", phase: 1, since: 781 }];

  it("does not relocate on a tick that is not a flip", () => {
    const level = loadLevel(LEVEL_WATER, 2);
    const body: ChefBody = {
      x: 4.5,
      y: 2.5,
      vx: 1,
      vy: 0,
      facing: 0,
      dashTicks: 0,
      dashCooldownTicks: 0,
    };
    predictEnvStep(level, SNAP_RETRACTED, 900, body);
    expect(body).toEqual({
      x: 4.5,
      y: 2.5,
      vx: 1,
      vy: 0,
      facing: 0,
      dashTicks: 0,
      dashCooldownTicks: 0,
    });
    expect(isSolid(level.world, 4, 2)).toBe(true);
  });

  it("relocates on the flip tick, and sets the tiles like applyEnvSnaps", () => {
    const level = loadLevel(LEVEL_WATER, 2);
    const snaps: EnvSnap[] = [{ id: "gangplank", phase: 0, since: 181 }];
    const body: ChefBody = {
      x: 4.5,
      y: 2.5,
      vx: 1,
      vy: 0,
      facing: 0,
      dashTicks: 0,
      dashCooldownTicks: 0,
    };
    predictEnvStep(level, snaps, 780, body);
    expect(body.x).toBe(4.5);
    expect(isSolid(level.world, 4, 2)).toBe(false);
    predictEnvStep(level, snaps, 781, body);
    expect(body).toMatchObject({ x: 3.5, y: 2.5, vx: 0, vy: 0 });
    expect(isSolid(level.world, 4, 2)).toBe(true);
    predictEnvStep(level, snaps, 1261, body);
    expect(isSolid(level.world, 4, 2)).toBe(false);
  });

  it("does nothing without snaps", () => {
    const level = loadLevel(LEVEL_WATER, 2);
    const solid = level.world.solid.slice();
    const body: ChefBody = {
      x: 4.5,
      y: 2.5,
      vx: 1,
      vy: 0,
      facing: 0,
      dashTicks: 0,
      dashCooldownTicks: 0,
    };
    predictEnvStep(level, [], 781, body);
    expect(body.x).toBe(4.5);
    expect(level.world.solid).toEqual(solid);
  });

  it("throws on bad data", () => {
    const level = loadLevel(LEVEL_WATER, 2);
    const body: ChefBody = {
      x: 2.5,
      y: 2.5,
      vx: 0,
      vy: 0,
      facing: 0,
      dashTicks: 0,
      dashCooldownTicks: 0,
    };
    expect(() => predictEnvStep(level, [{ id: "tide", phase: 0, since: 0 }], 900, body)).toThrow(
      "unknown environment mechanic: tide",
    );
    expect(() =>
      predictEnvStep(level, [{ id: "gangplank", phase: 2, since: 181 }], 900, body),
    ).toThrow(/phase/);
  });
});

describe("settleChefsOffTiles", () => {
  function retracted(): LevelRuntime {
    const level = loadLevel(LEVEL_WATER, 2);
    level.world.solid[2 * level.width + 4] = 1;
    return level;
  }

  it("relocates a body centred on a tile to the deck tile nearest to the body, at rest", () => {
    const level = retracted();
    // (5,2): 0.8² + 0.3² = 0.73 beats (5,1): 0.8² + 0.7² = 1.13 and (3,2): 1.2² + 0.3² = 1.53.
    const b: ChefBody = {
      x: 4.7,
      y: 2.2,
      vx: 3,
      vy: -2,
      facing: 9,
      dashTicks: 4,
      dashCooldownTicks: 7,
    };
    settleChefsOffTiles(level, [{ x: 4, y: 2 }], [b]);
    expect(b).toEqual({
      x: 5.5,
      y: 2.5,
      vx: 0,
      vy: 0,
      facing: 9,
      dashTicks: 4,
      dashCooldownTicks: 7,
    });
  });

  it("resolves tile collision for every body, moved or not", () => {
    const level = retracted();
    const overlapping: ChefBody = {
      x: 3.8,
      y: 2.5,
      vx: 0,
      vy: 0,
      facing: 0,
      dashTicks: 0,
      dashCooldownTicks: 0,
    };
    const clear: ChefBody = {
      x: 2.5,
      y: 2.5,
      vx: 0,
      vy: 0,
      facing: 0,
      dashTicks: 0,
      dashCooldownTicks: 0,
    };
    settleChefsOffTiles(level, [{ x: 4, y: 2 }], [overlapping, clear]);
    expect(overlapping.x).toBeCloseTo(4 - tuning().chefRadius, 12);
    expect(clear).toMatchObject({ x: 2.5, y: 2.5 });
  });

  it("does nothing with no tiles and no bodies", () => {
    const level = retracted();
    expect(() => settleChefsOffTiles(level, [], [])).not.toThrow();
  });
});
