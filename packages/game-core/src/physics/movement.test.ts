import type { InputMsg, PlayerSnap } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { createRng } from "../rng";
import { LEVEL_OPEN } from "../testing/fixtures";
import { setContentSource } from "../content";
import { FIXTURE_CONTENT, useFixtureContent } from "../testing/content";
import { FIXTURE_TUNING } from "../testing/fixtures";
import { facingVector, quantizeFacing } from "./facing";
import { TICK_DT, bodyFromSnap, stepMovement, toMoveInput } from "./movement";
import type { ChefBody, CollisionWorld, MoveInput } from "./types";
import { createCollisionWorld } from "./world";

useFixtureContent();

// Fixture tuning, restated for the hand-derived expectations below.
const WALK = 4.2;
const DASH = 11;
const DASH_TICKS = 9; // round(0.15 × 60)
const COOLDOWN_TICKS = 36; // round(0.6 × 60)

/** A grid of characters: "#" and "C" are solid, anything else is walkable. */
function worldFrom(grid: readonly string[]): CollisionWorld {
  return createCollisionWorld(grid[0]?.length ?? 0, grid.length, (x, y) => {
    const ch = grid[y]?.[x];
    return ch === "#" || ch === "C";
  });
}

function body(x: number, y: number, over: Partial<ChefBody> = {}): ChefBody {
  return { x, y, vx: 0, vy: 0, facing: 0, dashTicks: 0, dashCooldownTicks: 0, ...over };
}

function move(mx: number, my: number, dash = false): MoveInput {
  return { mx, my, dash };
}

const NONE = move(0, 0);
const BIG = createCollisionWorld(40, 40, () => false);
const OPEN = worldFrom(LEVEL_OPEN.grid);

const FIELDS = ["x", "y", "vx", "vy", "facing", "dashTicks", "dashCooldownTicks"] as const;

function expectSameBody(a: ChefBody, b: ChefBody, at: string): void {
  for (const k of FIELDS) expect(Object.is(a[k], b[k]), `${k} at ${at}`).toBe(true);
}

describe("TICK_DT", () => {
  it("is 1 / 60", () => {
    expect(TICK_DT).toBe(1 / 60);
  });
});

describe("toMoveInput", () => {
  it("scales a vector longer than 1 to length 1", () => {
    const m = toMoveInput({ mx: 3, my: 4 });
    expect(m.mx).toBeCloseTo(0.6, 15);
    expect(m.my).toBeCloseTo(0.8, 15);
    expect(m.dash).toBe(false);
  });

  it("keeps a vector of length ≤ 1 bit-for-bit", () => {
    expect(toMoveInput({ mx: 0.3, my: -0.4 })).toEqual({ mx: 0.3, my: -0.4, dash: false });
    expect(toMoveInput({ mx: 1, my: 0 })).toEqual({ mx: 1, my: 0, dash: false });
  });

  it("turns non-finite values into 0", () => {
    expect(toMoveInput({ mx: Number.NaN, my: 0.5 })).toEqual({ mx: 0, my: 0.5, dash: false });
    expect(toMoveInput({ mx: 1, my: Number.NaN })).toEqual({ mx: 1, my: 0, dash: false });
    expect(toMoveInput({ mx: Infinity, my: -Infinity })).toEqual({ mx: 0, my: 0, dash: false });
  });

  it("reads dash as true only for the value true", () => {
    expect(toMoveInput({ mx: 0, my: 0 }).dash).toBe(false);
    expect(toMoveInput({ mx: 0, my: 0, dash: true }).dash).toBe(true);
    const hostile = JSON.parse('{"mx":0,"my":0,"dash":"yes","prep":false,"seq":1}') as InputMsg;
    expect(toMoveInput(hostile).dash).toBe(false);
    const whole: InputMsg = { seq: 4, mx: 1, my: 0, prep: true, dash: true };
    expect(toMoveInput(whole)).toEqual({ mx: 1, my: 0, dash: true });
  });

  it("never gives a vector longer than 1, nor 0 for a huge finite one", () => {
    const rng = createRng(5);
    const scales = [1, 2, 1e3, 1e150, 1e200, Number.MAX_VALUE];
    for (let i = 0; i < 3000; i++) {
      const s = scales[i % scales.length] ?? 1;
      const ax = (rng.next() * 2 - 1) * s;
      const ay = (rng.next() * 2 - 1) * s;
      const m = toMoveInput({ mx: ax, my: ay });
      expect(Number.isFinite(m.mx) && Number.isFinite(m.my)).toBe(true);
      const len = Math.sqrt(m.mx * m.mx + m.my * m.my);
      expect(len).toBeLessThanOrEqual(1 + 2 ** -52);
      const longer = Math.max(Math.abs(ax), Math.abs(ay)) > 1 || ax * ax + ay * ay > 1;
      if (longer) expect(len).toBeGreaterThan(1 - 1e-15);
      else expect(m).toEqual({ mx: ax, my: ay, dash: false });
    }
    const huge = toMoveInput({ mx: Number.MAX_VALUE, my: 0 });
    expect(huge).toEqual({ mx: 1, my: 0, dash: false });
    const diagonal = toMoveInput({ mx: 1e300, my: -1e300 });
    expect(diagonal.mx).toBeCloseTo(Math.SQRT1_2, 15);
    expect(diagonal.my).toBeCloseTo(-Math.SQRT1_2, 15);
  });

  it("never lets a hostile message make the chef faster than walking", () => {
    const rng = createRng(6);
    for (let i = 0; i < 200; i++) {
      const s = 10 ** rng.int(300);
      const input = toMoveInput({ mx: (rng.next() * 2 - 1) * s, my: (rng.next() * 2 - 1) * s });
      const b = body(20, 20);
      for (let t = 0; t < 30; t++) {
        stepMovement(b, input, BIG, TICK_DT);
        expect(Math.sqrt(b.vx * b.vx + b.vy * b.vy)).toBeLessThanOrEqual(WALK * (1 + 1e-15));
      }
    }
  });
});

describe("stepMovement: walking", () => {
  it("accelerates at 40 tiles/s² to 4.2 tiles/s", () => {
    const b = body(10, 10);
    const expected = [0.6667, 1.3333, 2.0, 2.6667, 3.3333, 4.0, 4.2];
    for (const vx of expected) {
      stepMovement(b, move(1, 0), BIG, TICK_DT);
      expect(b.vx).toBeCloseTo(vx, 4);
      expect(b.vy).toBe(0);
    }
    expect(b.vx).toBe(WALK);
    expect(Math.abs(b.x - 10 - 18.2 / 60)).toBeLessThan(1e-9);
  });

  it("slows to exactly 0 within 7 ticks when the input is released", () => {
    const b = body(10, 10);
    for (let t = 0; t < 20; t++) stepMovement(b, move(1, 0), BIG, TICK_DT);
    for (let t = 0; t < 7; t++) stepMovement(b, NONE, BIG, TICK_DT);
    expect(b.vx).toBe(0);
    expect(b.vy).toBe(0);
    const x = b.x;
    stepMovement(b, NONE, BIG, TICK_DT);
    expect(b.x).toBe(x);
  });

  it("snaps to the target when it is exactly acceleration × dt away (≤, not <)", () => {
    // Find v with |target − v| computing to exactly 40 × dt, where the ordinary step would not
    // land exactly on the target, so only the snap gives the target bit-for-bit.
    const a = 40 * TICK_DT;
    let checked = 0;
    for (let f = 0; f < 256 && checked < 8; f++) {
      const u = facingVector(f);
      for (const [mx, my] of [
        [1, 0],
        [0, 1],
        [0.6, 0.8],
      ] as const) {
        const vx = mx * WALK - u.x * a;
        const vy = my * WALK - u.y * a;
        const dx = mx * WALK - vx;
        const dy = my * WALK - vy;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d !== a) continue;
        const stepX = vx + (dx / d) * 40 * TICK_DT;
        const stepY = vy + (dy / d) * 40 * TICK_DT;
        if (stepX === mx * WALK && stepY === my * WALK) continue;
        checked++;
        const b = body(20, 20, { vx, vy });
        stepMovement(b, move(mx, my), BIG, TICK_DT);
        expect(b.vx).toBe(mx * WALK);
        expect(b.vy).toBe(my * WALK);
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("turns with the acceleration as a vector step, not per axis", () => {
    const b = body(10, 10, { vx: WALK });
    stepMovement(b, move(0, 1), BIG, TICK_DT);
    // d = (−4.2, 4.2), |d| = 4.2√2; the step is 40/60 along d.
    const s = 40 / 60 / Math.SQRT2;
    expect(b.vx).toBeCloseTo(WALK - s, 12);
    expect(b.vy).toBeCloseTo(s, 12);
  });
});

describe("stepMovement: facing", () => {
  it("changes only with a non-zero move", () => {
    const b = body(10, 10, { facing: 17 });
    stepMovement(b, NONE, BIG, TICK_DT);
    expect(b.facing).toBe(17);
    stepMovement(b, move(0, -1), BIG, TICK_DT);
    expect(b.facing).toBe(192);
    stepMovement(b, NONE, BIG, TICK_DT);
    expect(b.facing).toBe(192);
    stepMovement(b, move(-Math.SQRT1_2, Math.SQRT1_2), BIG, TICK_DT);
    expect(b.facing).toBe(96);
  });
});

describe("stepMovement: dash", () => {
  it("from rest with no move goes along the facing at 11/60 per tick for 9 ticks", () => {
    const b = body(10, 10);
    let x = b.x;
    for (let t = 1; t <= DASH_TICKS; t++) {
      stepMovement(b, move(0, 0, t === 1), BIG, TICK_DT);
      if (t === 1) expect(b.dashTicks).toBe(8);
      expect(Math.abs(b.x - x - DASH / 60)).toBeLessThan(1e-9);
      x = b.x;
    }
    expect(Math.abs(b.x - 10 - 1.65)).toBeLessThan(1e-9);
    expect(b.y).toBe(10);
  });

  it("has exact boundary ticks: last dash tick, first tick after, last cooldown tick", () => {
    const b = body(10, 10);
    const states: { dashTicks: number; cd: number; vx: number }[] = [];
    for (let t = 1; t <= 40; t++) {
      stepMovement(b, move(0, 0, t === 1), BIG, TICK_DT);
      states.push({ dashTicks: b.dashTicks, cd: b.dashCooldownTicks, vx: b.vx });
    }
    const at = (t: number) => states[t - 1] ?? { dashTicks: -1, cd: -1, vx: Number.NaN };
    expect(at(1)).toEqual({ dashTicks: 8, cd: 35, vx: DASH });
    expect(at(DASH_TICKS - 1)).toEqual({ dashTicks: 1, cd: COOLDOWN_TICKS - 8, vx: DASH });
    // Tick 9, the last dash tick: it moved at dash speed (checked above), then the dash-end
    // clamp left it at exactly the walking speed.
    expect(at(DASH_TICKS)).toEqual({ dashTicks: 0, cd: COOLDOWN_TICKS - DASH_TICKS, vx: WALK });
    // Tick 10: the first tick after the dash decelerates at 40 tiles/s² from the walking speed.
    expect(at(DASH_TICKS + 1).dashTicks).toBe(0);
    expect(at(DASH_TICKS + 1).vx).toBeCloseTo(WALK - 40 / 60, 12);
    expect(at(DASH_TICKS + 1).vx).toBeLessThanOrEqual(WALK);
    // Tick 35 leaves 1 cooldown tick; tick 36 is the last tick of the cooldown.
    expect(at(COOLDOWN_TICKS - 1).cd).toBe(1);
    expect(at(COOLDOWN_TICKS).cd).toBe(0);
  });

  it("rejects a dash on the last tick of the cooldown and accepts it on the next", () => {
    const rejected = body(10, 10);
    for (let t = 1; t <= COOLDOWN_TICKS; t++) {
      stepMovement(rejected, move(0, 0, t === 1 || t === COOLDOWN_TICKS), BIG, TICK_DT);
    }
    expect(rejected.dashTicks).toBe(0);
    expect(rejected.dashCooldownTicks).toBe(0);

    const accepted = body(10, 10);
    for (let t = 1; t <= COOLDOWN_TICKS + 1; t++) {
      stepMovement(accepted, move(0, 0, t === 1 || t === COOLDOWN_TICKS + 1), BIG, TICK_DT);
    }
    expect(accepted.dashTicks).toBe(DASH_TICKS - 1);
    expect(accepted.dashCooldownTicks).toBe(COOLDOWN_TICKS - 1);
    expect(accepted.vx).toBe(DASH);
  });

  it("does not restart while dashing", () => {
    const b = body(10, 10);
    stepMovement(b, move(0, 0, true), BIG, TICK_DT);
    for (let t = 2; t <= 5; t++) stepMovement(b, move(0, 0, true), BIG, TICK_DT);
    expect(b.dashTicks).toBe(4);
    expect(b.dashCooldownTicks).toBe(31);
  });

  it("holding dash every tick starts dashes at ticks 1, 37 and 73 only", () => {
    const b = body(20, 20);
    const starts: number[] = [];
    for (let t = 1; t <= 100; t++) {
      const before = b.dashTicks;
      stepMovement(b, move(0, 0, true), BIG, TICK_DT);
      if (b.dashTicks === DASH_TICKS - 1 && before === 0) starts.push(t);
    }
    expect(starts).toEqual([1, 37, 73]);
  });

  it("with move input (0, 1) goes down whatever the facing", () => {
    for (const facing of [0, 64, 128, 192, 37]) {
      const b = body(10, 10, { facing });
      stepMovement(b, move(0, 1, true), BIG, TICK_DT);
      expect(b.vx).toBe(0);
      expect(b.vy).toBe(DASH);
      expect(b.facing).toBe(64);
    }
  });

  it("keeps its direction while the move input changes, but the facing follows", () => {
    const b = body(10, 10);
    stepMovement(b, move(1, 0, true), BIG, TICK_DT);
    for (let t = 2; t <= DASH_TICKS; t++) {
      const { x, y } = b;
      stepMovement(b, move(0, -1), BIG, TICK_DT);
      expect(b.x - x).toBeCloseTo(DASH * TICK_DT, 12);
      expect(b.y).toBe(y);
      expect(b.vx).toBe(t < DASH_TICKS ? DASH : WALK);
      expect(b.vy).toBe(0);
      expect(b.facing).toBe(192);
    }
  });

  it("from rest with no input travels 110.2/60 = 1.83667 tiles in 15 ticks, then stops", () => {
    // Ticks 1–9 at 11 tiles/s: 99/60. Tick 9 leaves v = 4.2 (dash-end clamp); ticks 10–15
    // decelerate by 2/3 per tick: 3.5333 + 2.8667 + 2.2 + 1.5333 + 0.8667 + 0.2 = 11.2, so 11.2/60.
    // Tick 16 snaps 0.2 to 0. Total (99 + 11.2) / 60 = 1.836666…
    const b = body(10, 10);
    const xs: number[] = [];
    for (let t = 1; t <= 30; t++) {
      stepMovement(b, move(0, 0, t === 1), BIG, TICK_DT);
      xs.push(b.x);
    }
    expect(Math.abs(b.x - 10 - 110.2 / 60)).toBeLessThan(1e-9);
    expect(xs[14]).toBeGreaterThan(xs[13] ?? Infinity); // tick 15 still moves
    expect(xs[15]).toBe(xs[14]); // tick 16 does not
    expect(xs[29]).toBe(xs[14]);
    expect(b.vx).toBe(0);
  });

  it("never leaves the dash faster than walking, in any direction", () => {
    for (let f = 0; f < 256; f += 5) {
      const b = body(20, 20, { facing: f });
      for (let t = 1; t <= DASH_TICKS + 1; t++) stepMovement(b, move(0, 0, t === 1), BIG, TICK_DT);
      const speed = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
      expect(speed).toBeLessThanOrEqual(WALK);
    }
  });

  it("holding a direction, continues at walking speed with no dip below it", () => {
    for (const [mx, my] of [
      [1, 0],
      [0, -1],
      [-Math.SQRT1_2, Math.SQRT1_2],
      [0.6, -0.8],
    ] as const) {
      const b = body(20, 20);
      for (let t = 1; t <= 40; t++) {
        stepMovement(b, move(mx, my, t === 1), BIG, TICK_DT);
        const speed = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
        if (t < DASH_TICKS) expect(speed).toBeCloseTo(DASH, 12);
        else expect(Math.abs(speed - WALK)).toBeLessThan(1e-12);
      }
      if (mx === 1) expect(b.vx).toBe(WALK);
    }
  });

  it("dashes in the direction of a move too small to square, as the facing does", () => {
    for (const [mx, my] of [
      [1e-200, 0],
      [0, -1e-200],
      [1e-200, 1e-200],
      [-3e-310, 1e-310],
      [5e-324, -5e-324],
    ] as const) {
      const b = body(20, 20, { facing: 100 });
      stepMovement(b, move(mx, my, true), BIG, TICK_DT);
      expect(b.facing).toBe(quantizeFacing(mx, my));
      const f = facingVector(b.facing);
      // Same direction as the facing, to within half a facing step (π/256 rad).
      expect((b.vx * f.x + b.vy * f.y) / DASH).toBeGreaterThan(Math.cos(Math.PI / 256) - 1e-12);
      expect(Math.sqrt(b.vx * b.vx + b.vy * b.vy)).toBeCloseTo(DASH, 12);
    }
    const exact = body(20, 20, { facing: 100 });
    stepMovement(exact, move(1e-200, 0, true), BIG, TICK_DT);
    expect(exact.vx).toBe(DASH);
    expect(exact.vy).toBe(0);
  });

  it("continues along the facing after a head-on wall zeroes it, without turning (G9)", () => {
    // Dash left into the wall from (1.5, 2.5) facing 128, then down into the floor facing 64:
    // the facing vectors carry ~1e-16 of the other axis, which must not become a sideways dash.
    for (const [facing, start] of [
      [128, body(1.5, 2.5, { facing: 128 })],
      [64, body(2.5, 5.5, { facing: 64 })],
      [192, body(2.5, 1.5, { facing: 192 })],
      [0, body(5.5, 2.5, { facing: 0 })],
    ] as const) {
      const b = { ...start };
      for (let t = 1; t <= DASH_TICKS; t++) {
        stepMovement(b, move(0, 0, t === 1), OPEN, TICK_DT);
        expect(b.facing).toBe(facing);
        expect(Math.abs(b.x - start.x) + Math.abs(b.y - start.y)).toBeLessThan(0.2);
      }
      // The clamp leaves a stalled dash alone: it is already slower than walking.
      expect(b.vx).toBe(0);
      expect(b.vy).toBe(0);
      const v = facingVector(facing);
      expect(Math.abs(b.x - start.x - v.x * 0.15)).toBeLessThan(1e-9);
      expect(Math.abs(b.y - start.y - v.y * 0.15)).toBeLessThan(1e-9);
    }
  });

  it("a dash along the facing whose velocity a wall zeroed resumes at full speed when facing away", () => {
    const b = body(1.5, 2.5, { facing: 128 });
    stepMovement(b, move(0, 0, true), OPEN, TICK_DT);
    expect(b.vx).toBe(0);
    // Turning during the dash only turns the facing; v is zero, so the dash follows the facing.
    stepMovement(b, move(1, 0), OPEN, TICK_DT);
    expect(b.vx).toBe(DASH);
  });
});

describe("stepMovement: contract checks", () => {
  it("throws unless dashSpeed × dt < chefRadius < 0.5", () => {
    const withTuning = (over: Partial<typeof FIXTURE_TUNING>) => {
      setContentSource({ ...FIXTURE_CONTENT, tuning: { ...FIXTURE_TUNING, ...over } });
      return () => stepMovement(body(2.5, 2.5), NONE, OPEN, TICK_DT);
    };
    expect(withTuning({ dashSpeed: 30 })).toThrow(/dashSpeed × dt < chefRadius < 0\.5/);
    expect(withTuning({ chefRadius: 0.15 })).toThrow(/chefRadius/);
    expect(withTuning({ chefRadius: 0.5 })).toThrow(/chefRadius/);
    expect(withTuning({ chefRadius: Number.NaN })).toThrow(/chefRadius/);
    expect(withTuning({ chefRadius: 0.45, dashSpeed: 20 })).not.toThrow();
  });

  it("throws unless dt is TICK_DT", () => {
    expect(() => stepMovement(body(2, 2), NONE, OPEN, 1 / 30)).toThrow();
    expect(() => stepMovement(body(2, 2), NONE, OPEN, 0.016666)).toThrow();
  });

  it("writes only the seven body fields", () => {
    const written = new Set<string | symbol>();
    const target = body(2.5, 1.5, { facing: 3 });
    const proxied = new Proxy(target, {
      set(t, key, value: unknown, receiver) {
        written.add(key);
        return Reflect.set(t, key, value, receiver);
      },
      defineProperty(t, key, attrs) {
        written.add(key);
        return Reflect.defineProperty(t, key, attrs);
      },
    });
    for (let t = 0; t < 60; t++) stepMovement(proxied, move(-1, 0, t % 20 === 0), OPEN, TICK_DT);
    for (const key of written) expect(FIELDS as readonly (string | symbol)[]).toContain(key);
  });

  it("reads only width, height and solid from the world", () => {
    const read = new Set<string | symbol>();
    const proxied = new Proxy(OPEN, {
      get(t, key, receiver) {
        read.add(key);
        return Reflect.get(t, key, receiver) as unknown;
      },
    });
    const b = body(2.5, 1.5);
    for (let t = 0; t < 60; t++) stepMovement(b, move(-1, -1, t % 20 === 0), proxied, TICK_DT);
    expect([...read].sort()).toEqual(["height", "solid", "width"]);
  });

  it("does not write the world or the input", () => {
    const solid = Uint8Array.from(OPEN.solid);
    const input = Object.freeze(move(-1, 1, true));
    const b = body(2.5, 1.5);
    for (let t = 0; t < 60; t++) stepMovement(b, input, OPEN, TICK_DT);
    expect(Array.from(OPEN.solid)).toEqual(Array.from(solid));
  });
});

/** The fixed pseudo-random input script: 8 directions, zero, analog vectors and dash presses. */
function script(ticks: number): MoveInput[] {
  const rng = createRng(7);
  const out: MoveInput[] = [];
  let mx = 0;
  let my = 0;
  for (let t = 0; t < ticks; t++) {
    if (rng.next() < 0.15) {
      mx = rng.int(3) - 1;
      my = rng.int(3) - 1;
      if (rng.next() < 0.3) {
        mx = rng.next() * 2 - 1;
        my = rng.next() * 2 - 1;
      }
    }
    out.push(toMoveInput(rng.next() < 0.05 ? { mx, my, dash: true } : { mx, my }));
  }
  return out;
}

describe("stepMovement: determinism", () => {
  const inputs = script(600);

  it("gives bit-identical bodies on every tick of two runs", () => {
    const a = body(2.5, 2.5);
    const b = body(2.5, 2.5);
    inputs.forEach((input, t) => {
      stepMovement(a, input, OPEN, TICK_DT);
      stepMovement(b, input, OPEN, TICK_DT);
      expectSameBody(a, b, `tick ${t + 1}`);
    });
  });

  it("gives the same bodies when the run is split in two with a copied body", () => {
    const whole = body(2.5, 2.5);
    const trace: ChefBody[] = [];
    for (const input of inputs) {
      stepMovement(whole, input, OPEN, TICK_DT);
      trace.push({ ...whole });
    }
    for (const split of [1, 137, 300, 599]) {
      let part = body(2.5, 2.5);
      inputs.forEach((input, t) => {
        if (t === split) part = { ...part };
        stepMovement(part, input, OPEN, TICK_DT);
        const expected = trace[t];
        if (expected === undefined) throw new Error("missing trace entry");
        expectSameBody(part, expected, `tick ${t + 1} (split at ${split})`);
      });
    }
  });
});

describe("bodyFromSnap", () => {
  it("restores a snapshot without the own-player fields", () => {
    const snap: PlayerSnap = { slot: 0, x: 250, y: 150, facing: 64, flags: 0 };
    expect(bodyFromSnap(snap)).toEqual({
      x: 2.5,
      y: 1.5,
      vx: 0,
      vy: 0,
      facing: 64,
      dashTicks: 0,
      dashCooldownTicks: 0,
    });
  });

  it("restores velocity and dash state from the own entry", () => {
    const snap: PlayerSnap = {
      slot: 2,
      x: 135,
      y: 512,
      facing: 200,
      flags: 1,
      vx: -420,
      vy: 7,
      dashT: 3,
      dashCd: 30,
    };
    expect(bodyFromSnap(snap)).toEqual({
      x: 1.35,
      y: 5.12,
      vx: -4.2,
      vy: 0.07,
      facing: 200,
      dashTicks: 3,
      dashCooldownTicks: 30,
    });
  });

  it("restores another chef's rounded entry to within 0.005 tiles", () => {
    const b = body(2.5, 2.5);
    for (const input of script(240)) {
      stepMovement(b, input, OPEN, TICK_DT);
      const back = bodyFromSnap({
        slot: 0,
        x: Math.round(b.x * 100),
        y: Math.round(b.y * 100),
        facing: b.facing,
        flags: 0,
        vx: Math.round(b.vx * 100),
        vy: Math.round(b.vy * 100),
        dashT: b.dashTicks,
        dashCd: b.dashCooldownTicks,
      });
      expect(Math.abs(back.x - b.x)).toBeLessThanOrEqual(0.005 + 1e-12);
      expect(Math.abs(back.y - b.y)).toBeLessThanOrEqual(0.005 + 1e-12);
      expect(back.facing).toBe(b.facing);
      expect(back.dashTicks).toBe(b.dashTicks);
      expect(back.dashCooldownTicks).toBe(b.dashCooldownTicks);
    }
  });
});
