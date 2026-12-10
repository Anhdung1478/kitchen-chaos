import { getLevel } from "@kc/game-content";
import { loadLevel, stepMovement, TICK_DT, toMoveInput, type ChefBody } from "@kc/game-core";
import { describe, expect, it } from "vitest";
import type { InputMsg } from "../net/protocol";
import {
  bodyFromOwnSnap,
  copyBody,
  createPredictionWorld,
  facingRadians,
  stepBody,
} from "./coreAdapter";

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
