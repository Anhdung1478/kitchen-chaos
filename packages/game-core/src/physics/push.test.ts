import { describe, expect, it } from "vitest";
import { createRng } from "../rng";
import { FIXTURE_CONTENT, useFixtureContent } from "../testing/content";
import { FIXTURE_TUNING, LEVEL_OPEN } from "../testing/fixtures";
import { setContentSource } from "../content";
import { MAX_PUSH_RADII, resolveChefPushes } from "./push";
import type { ChefBody, CollisionWorld } from "./types";
import { createCollisionWorld, isSolid } from "./world";

useFixtureContent();

// Fixture tuning restated for hand-derived expectations: chefRadius 0.35, chefPushFraction 0.5.
const R = 0.35;

function worldFrom(grid: readonly string[]): CollisionWorld {
  return createCollisionWorld(grid[0]?.length ?? 0, grid.length, (x, y) => grid[y]?.[x] === "#");
}

const OPEN_WORLD = worldFrom(LEVEL_OPEN.grid);
const BIG = worldFrom([
  "##########",
  "#........#",
  "#........#",
  "#........#",
  "#........#",
  "#........#",
  "#........#",
  "##########",
]);

function body(x: number, y: number, over: Partial<ChefBody> = {}): ChefBody {
  return { x, y, vx: 0, vy: 0, facing: 0, dashTicks: 0, dashCooldownTicks: 0, ...over };
}

function dist(a: ChefBody, b: ChefBody): number {
  return Math.sqrt((b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y));
}

function overlapsSolid(b: ChefBody, world: CollisionWorld): boolean {
  for (let ty = Math.floor(b.y - R); ty <= Math.floor(b.y + R); ty++) {
    for (let tx = Math.floor(b.x - R); tx <= Math.floor(b.x + R); tx++) {
      if (!isSolid(world, tx, ty)) continue;
      const dx = b.x - Math.min(Math.max(b.x, tx), tx + 1);
      const dy = b.y - Math.min(Math.max(b.y, ty), ty + 1);
      if (dx * dx + dy * dy < R * R - 1e-9) return true;
    }
  }
  return false;
}

function snapshot(bs: ChefBody[]): number[] {
  return bs.flatMap((b) => [b.x, b.y]);
}

describe("resolveChefPushes", () => {
  it("two chefs 0.2 apart end 0.45 apart after one call, each moved 0.125", () => {
    const a = body(3, 3.5);
    const b = body(3.2, 3.5);
    resolveChefPushes([a, b], BIG);
    expect(a.x).toBeCloseTo(2.875, 12);
    expect(b.x).toBeCloseTo(3.325, 12);
    expect(dist(a, b)).toBeCloseTo(0.45, 12);
    expect(a.y).toBe(3.5);
  });

  it("the overlap is below 1e-6 after 20 calls", () => {
    const a = body(3, 3.5);
    const b = body(3.2, 3.5);
    for (let i = 0; i < 20; i++) resolveChefPushes([a, b], BIG);
    expect(2 * R - dist(a, b)).toBeLessThan(1e-6);
  });

  it("identical centres: the first body goes to smaller x, y unchanged", () => {
    const a = body(3, 3.5);
    const b = body(3, 3.5);
    resolveChefPushes([a, b], BIG);
    expect(a.x).toBeCloseTo(3 - 0.175, 12);
    expect(b.x).toBeCloseTo(3 + 0.175, 12);
    expect(a.y).toBe(3.5);
    expect(b.y).toBe(3.5);
  });

  it("chefs that do not overlap are untouched, even touching exactly", () => {
    const a = body(3, 3.5);
    const b = body(3.7, 3.5);
    resolveChefPushes([a, b], BIG);
    expect([a.x, a.y, b.x, b.y]).toEqual([3, 3.5, 3.7, 3.5]);
  });

  it("an empty list and a single chef are fine", () => {
    resolveChefPushes([], BIG);
    const a = body(3, 3.5);
    resolveChefPushes([a], BIG);
    expect([a.x, a.y]).toEqual([3, 3.5]);
  });

  it("a chef pushed toward the left wall stays outside it", () => {
    const a = body(1.4, 1.5);
    const b = body(1.6, 1.5);
    for (let i = 0; i < 30; i++) {
      resolveChefPushes([b, a], OPEN_WORLD);
      expect(a.x).toBeGreaterThanOrEqual(1.35 - 1e-12);
      expect(b.x).toBeGreaterThanOrEqual(1.35 - 1e-12);
    }
    // a (second in the array) is pushed toward -x, against the wall
    expect(overlapsSolid(a, OPEN_WORLD)).toBe(false);
    expect(overlapsSolid(b, OPEN_WORLD)).toBe(false);
  });

  it("velocity, facing and dash fields are unchanged", () => {
    const a = body(3, 3.5, { vx: 1.5, vy: -2, facing: 77, dashTicks: 3, dashCooldownTicks: 9 });
    const b = body(3.2, 3.5, { vx: -4, vy: 0.5, facing: 200, dashTicks: 0, dashCooldownTicks: 1 });
    resolveChefPushes([a, b], BIG);
    expect([a.vx, a.vy, a.facing, a.dashTicks, a.dashCooldownTicks]).toEqual([1.5, -2, 77, 3, 9]);
    expect([b.vx, b.vy, b.facing, b.dashTicks, b.dashCooldownTicks]).toEqual([-4, 0.5, 200, 0, 1]);
  });

  it("three chefs in a row, 0.5 apart: equals the hand-computed pair pushes (0,1), (0,2), (1,2)", () => {
    const bs = [body(3, 3.5), body(3.5, 3.5), body(4, 3.5)];
    resolveChefPushes(bs, BIG);
    // (0,1): overlap 0.2, s 0.05 -> x0 2.95, x1 3.55
    // (0,2): d 1.05 >= 0.7, no push
    // (1,2): d 0.45, overlap 0.25, s 0.0625 -> x1 3.4875, x2 4.0625
    expect(bs[0]?.x).toBeCloseTo(2.95, 12);
    expect(bs[1]?.x).toBeCloseTo(3.4875, 12);
    expect(bs[2]?.x).toBeCloseTo(4.0625, 12);
  });

  it("a later pair sees the positions the earlier pair produced", () => {
    // 0 and 1 coincide, 2 sits 0.3 right of them: (0,1) moves 0 and 1 by 0.175, (0,2) then sees 0 at 2.825.
    const bs = [body(3, 3.5), body(3, 3.5), body(3.3, 3.5)];
    resolveChefPushes(bs, BIG);
    // (0,1): x0 2.825, x1 3.175. (0,2): d 0.475, overlap 0.225, s 0.05625 -> x0 2.76875, x2 3.35625.
    // (1,2): d 0.18125, overlap 0.51875, s 0.1296875 -> x1 3.0453125, x2 3.4859375.
    // Chefs 0 and 2 were then moved 0.23125 and 0.1859375 in total, above the 0.175 cap, so each
    // is scaled back to exactly 0.175 from its start; chef 1 moved 0.0453125 and is untouched.
    expect(bs[0]?.x).toBeCloseTo(2.825, 12);
    expect(bs[1]?.x).toBeCloseTo(3.0453125, 12);
    expect(bs[2]?.x).toBeCloseTo(3.475, 12);
  });

  it("the array order decides: swapping two coincident chefs swaps who goes left", () => {
    const a = body(3, 3.5, { facing: 1 });
    const b = body(3, 3.5, { facing: 2 });
    resolveChefPushes([b, a], BIG);
    expect(b.x).toBeLessThan(a.x);
  });

  it("the same input run twice gives bit-identical output", () => {
    const make = (): ChefBody[] => {
      const rng = createRng(7);
      return Array.from({ length: 4 }, () => body(3 + rng.next() * 0.6, 3 + rng.next() * 0.6));
    };
    const one = make();
    const two = make();
    for (let i = 0; i < 5; i++) {
      resolveChefPushes(one, BIG);
      resolveChefPushes(two, BIG);
    }
    expect(snapshot(one)).toEqual(snapshot(two));
  });

  it("two equal chefs end symmetric about their midpoint", () => {
    const a = body(3, 3.5, { vx: 1 });
    const b = body(3.3, 3.5, { vx: -1 });
    resolveChefPushes([a, b], BIG);
    expect(Math.abs(a.x + b.x - 6.3)).toBeLessThan(1e-12);
    expect(a.y + b.y).toBe(7);
  });

  it("a diagonal overlap is pushed along the line of centres", () => {
    const a = body(3, 3);
    const b = body(3.3, 3.4); // d = 0.5
    resolveChefPushes([a, b], BIG);
    const s = (0.2 * 0.5) / 2;
    expect(a.x).toBeCloseTo(3 - 0.6 * s, 12);
    expect(a.y).toBeCloseTo(3 - 0.8 * s, 12);
    expect(b.x).toBeCloseTo(3.3 + 0.6 * s, 12);
    expect(b.y).toBeCloseTo(3.4 + 0.8 * s, 12);
  });
});

describe("walls and corners", () => {
  it("two chefs overlapping next to a wall: neither overlaps a solid tile afterwards", () => {
    const a = body(1.36, 3.5);
    const b = body(1.55, 3.5);
    resolveChefPushes([b, a], BIG);
    expect(overlapsSolid(a, BIG)).toBe(false);
    expect(overlapsSolid(b, BIG)).toBe(false);
    const c = body(8.64, 2.5);
    const d = body(8.4, 2.5);
    resolveChefPushes([d, c], BIG);
    expect(overlapsSolid(c, BIG)).toBe(false);
    expect(overlapsSolid(d, BIG)).toBe(false);
  });

  it("a chef pinned in a corner does not jitter and is not squeezed through the wall", () => {
    const a = body(1.35, 1.35);
    const b = body(1.7, 1.7);
    let prev: number[] = [];
    for (let t = 0; t < 300; t++) {
      resolveChefPushes([b, a], BIG);
      expect(a.x).toBeGreaterThanOrEqual(1.35 - 1e-12);
      expect(a.y).toBeGreaterThanOrEqual(1.35 - 1e-12);
      expect(overlapsSolid(a, BIG)).toBe(false);
      expect(overlapsSolid(b, BIG)).toBe(false);
      if (t === 298) prev = snapshot([a, b]);
    }
    expect(snapshot([a, b])).toEqual(prev); // bit-identical once settled
    expect(dist(a, b)).toBeGreaterThanOrEqual(2 * R - 1e-6);
  });

  it("a chef pinned in a corner by a chef that cannot move away stays put without jitter", () => {
    // Narrow dead end: the pinner is boxed in too, so the pair settles as close to 0.7 as walls allow.
    const world = worldFrom(["####", "#..#", "####"]);
    const a = body(1.35, 1.5);
    const b = body(1.6, 1.5);
    let prev: number[] = [];
    for (let t = 0; t < 300; t++) {
      resolveChefPushes([b, a], world);
      expect(a.x).toBeGreaterThanOrEqual(1.35 - 1e-12);
      expect(b.x).toBeGreaterThanOrEqual(1.35 - 1e-12);
      if (t === 298) prev = snapshot([a, b]);
    }
    expect(snapshot([a, b])).toEqual(prev);
    expect(dist(a, b)).toBeGreaterThanOrEqual(2 * R - 1e-6);
  });
});

describe("clusters", () => {
  it("per-chef push in one tick is bounded by MAX_PUSH_RADII * radius, far below the radius", () => {
    expect(MAX_PUSH_RADII * R).toBeLessThan(R);
    expect(MAX_PUSH_RADII).toBeLessThanOrEqual(0.5);
    const rng = createRng(11);
    for (let trial = 0; trial < 500; trial++) {
      const n = 2 + Math.floor(rng.next() * 3);
      const bs = Array.from({ length: n }, () =>
        // many coincident or nearly coincident starts: the worst case for the push
        body(
          4 + (trial % 3 === 0 ? 0 : rng.next() * 0.5),
          3.5 + (trial % 3 === 0 ? 0 : rng.next() * 0.5),
        ),
      );
      const before = snapshot(bs);
      resolveChefPushes(bs, BIG);
      bs.forEach((b, i) => {
        const dx = b.x - (before[2 * i] ?? 0);
        const dy = b.y - (before[2 * i + 1] ?? 0);
        expect(Math.sqrt(dx * dx + dy * dy)).toBeLessThanOrEqual(MAX_PUSH_RADII * R + 1e-12);
      });
    }
  });

  it("four coincident chefs separate along x, finitely, and then stop moving", () => {
    const bs = [body(5, 3.5), body(5, 3.5), body(5, 3.5), body(5, 3.5)];
    for (let t = 0; t < 400; t++) resolveChefPushes(bs, BIG);
    for (const b of bs) expect(Number.isFinite(b.x) && Number.isFinite(b.y)).toBe(true);
    const before = snapshot(bs);
    resolveChefPushes(bs, BIG);
    expect(snapshot(bs)).toEqual(before);
  });

  it("random clusters of 3 and 4 chefs separate and stop moving within 400 ticks", () => {
    const rng = createRng(2024);
    for (let trial = 0; trial < 100; trial++) {
      const n = 3 + (trial % 2);
      const bs = Array.from({ length: n }, () => body(3.5 + rng.next() * 3, 2 + rng.next() * 3));
      for (let t = 0; t < 400; t++) resolveChefPushes(bs, BIG);
      const settled = snapshot(bs);
      resolveChefPushes(bs, BIG);
      expect(snapshot(bs)).toEqual(settled);
      for (let i = 0; i < n; i++) {
        const a = bs[i];
        if (a === undefined) continue;
        expect(overlapsSolid(a, BIG)).toBe(false);
        for (let j = i + 1; j < n; j++) {
          const b = bs[j];
          if (b === undefined) continue;
          expect(dist(a, b)).toBeGreaterThanOrEqual(2 * R - 1e-6);
        }
      }
    }
  });

  it("a degenerate cluster in a one-tile corridor stays in the free tiles, drifts boundedly and converges", () => {
    const corridor = worldFrom(["######", "#....#", "######"]);
    const bs = [body(2, 1.5), body(2, 1.5), body(2, 1.5), body(2.1, 1.5)];
    const startX = bs.map((b) => b.x);
    const change: number[] = [];
    let drift = 0;
    for (let t = 0; t < 300; t++) {
      const before = snapshot(bs);
      resolveChefPushes(bs, corridor);
      let c = 0;
      bs.forEach((b, i) => {
        expect(Number.isFinite(b.x) && Number.isFinite(b.y)).toBe(true);
        expect(overlapsSolid(b, corridor)).toBe(false);
        // the free centre range of the corridor: x in [1 + r, 5 - r], y in [1 + r, 2 - r]
        expect(b.x).toBeGreaterThanOrEqual(1.35 - 1e-9);
        expect(b.x).toBeLessThanOrEqual(4.65 + 1e-9);
        expect(b.y).toBeGreaterThanOrEqual(1.35 - 1e-9);
        expect(b.y).toBeLessThanOrEqual(1.65 + 1e-9);
        c = Math.max(c, Math.abs(b.x - (before[2 * i] ?? 0)));
        drift = Math.max(drift, Math.abs(b.x - (startX[i] ?? 0)));
      });
      change.push(c);
    }
    // Pairs push along the corridor axis only, and the four chefs end in one pile of width
    // 3 * 2r = 2.1 that contains where they started, so no chef drifts further than that.
    expect(drift).toBeLessThanOrEqual(6 * R);
    expect(change[299] ?? 1).toBeLessThan(change[30] ?? 0);
    expect(change[299] ?? 1).toBeLessThan(1e-6);
  });

  it("four coincident chefs: the lowest slot is capped (uncapped sequential sum 0.4046875)", () => {
    const bs = [body(5, 3.5), body(5, 3.5), body(5, 3.5), body(5, 3.5)];
    resolveChefPushes(bs, BIG);
    // Uncapped, pair by pair: chef 0 moves -0.175 (0,1), -0.13125 (0,2), -0.0984375 (0,3) = -0.4046875.
    // Chef 1 ends +0.45390625, chef 2 -0.2037109375, chef 3 +0.1544921875 (below the cap, untouched).
    expect(bs[0]?.x).toBeCloseTo(5 - 0.175, 12);
    expect(bs[1]?.x).toBeCloseTo(5 + 0.175, 12);
    expect(bs[2]?.x).toBeCloseTo(5 - 0.175, 12);
    expect(bs[3]?.x).toBeCloseTo(5.1544921875, 12);
    bs.forEach((b) => expect(b.y).toBe(3.5));
  });

  it("the cap scales the displacement vector (direction kept), not each axis", () => {
    const rng = createRng(99);
    let capped = 0;
    for (let trial = 0; trial < 200; trial++) {
      const bs = Array.from({ length: 4 }, () =>
        body(4 + rng.next() * 0.3, 3.5 + rng.next() * 0.3),
      );
      // independent reference: the uncapped sequential pair pushes
      const ref = bs.map((b) => ({ x: b.x, y: b.y }));
      for (let i = 0; i < 4; i++) {
        for (let j = i + 1; j < 4; j++) {
          const a = ref[i];
          const b = ref[j];
          if (a === undefined || b === undefined) continue;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const d = Math.sqrt(dx * dx + dy * dy);
          if (!(2 * R - d > 0)) continue;
          const s = ((2 * R - d) * 0.5) / 2;
          a.x -= (dx / d) * s;
          a.y -= (dy / d) * s;
          b.x += (dx / d) * s;
          b.y += (dy / d) * s;
        }
      }
      const start = snapshot(bs);
      resolveChefPushes(bs, BIG);
      bs.forEach((b, i) => {
        const ux = (ref[i]?.x ?? 0) - (start[2 * i] ?? 0);
        const uy = (ref[i]?.y ?? 0) - (start[2 * i + 1] ?? 0);
        const len = Math.sqrt(ux * ux + uy * uy);
        const k = len > R / 2 ? R / 2 / len : 1;
        if (k < 1 && Math.abs(ux) > 1e-3 && Math.abs(uy) > 1e-3) capped++;
        expect(b.x - (start[2 * i] ?? 0)).toBeCloseTo(ux * k, 10);
        expect(b.y - (start[2 * i + 1] ?? 0)).toBeCloseTo(uy * k, 10);
      });
    }
    expect(capped).toBeGreaterThan(20);
  });

  it("clusters against a wall or in a corner never end inside a solid tile", () => {
    const rng = createRng(5);
    for (let trial = 0; trial < 300; trial++) {
      const n = 2 + (trial % 3);
      const ox = trial % 2 === 0 ? 1.35 : 8.65 - 0.5;
      const oy = trial % 4 < 2 ? 1.35 : 6.65 - 0.5;
      const bs = Array.from({ length: n }, () =>
        trial % 5 === 0 ? body(ox, oy) : body(ox + rng.next() * 0.5, oy + rng.next() * 0.5),
      );
      for (let t = 0; t < 5; t++) {
        resolveChefPushes(bs, BIG);
        for (const b of bs) {
          expect(Number.isFinite(b.x) && Number.isFinite(b.y)).toBe(true);
          expect(overlapsSolid(b, BIG)).toBe(false);
        }
      }
    }
  });
});

describe("tuning values and thresholds", () => {
  function withTuning(radius: number, fraction: number): void {
    setContentSource({
      ...FIXTURE_CONTENT,
      tuning: { ...FIXTURE_TUNING, chefRadius: radius, chefPushFraction: fraction },
    });
  }

  it("uses chefRadius and chefPushFraction from the tuning data", () => {
    withTuning(0.25, 0.8);
    const a = body(3, 3.5);
    const b = body(3.2, 3.5);
    resolveChefPushes([a, b], BIG);
    // overlap 0.5 - 0.2 = 0.3, s = 0.3 * 0.8 / 2 = 0.12 (below the cap 0.125)
    expect(a.x).toBeCloseTo(2.88, 12);
    expect(b.x).toBeCloseTo(3.32, 12);
  });

  it("with fraction 1 a coincident pair would move a full radius, so the cap (r / 2) applies", () => {
    withTuning(0.25, 1);
    const a = body(5, 3.5);
    const b = body(5, 3.5);
    resolveChefPushes([a, b], BIG);
    expect(a.x).toBeCloseTo(4.875, 12);
    expect(b.x).toBeCloseTo(5.125, 12);
  });

  it("the coincident threshold: just above 1e-9 uses the line of centres, just below uses (1, 0)", () => {
    const above = [body(3, 3.5), body(3, 3.5 + 2e-9)];
    resolveChefPushes(above, BIG);
    expect(above[0]?.x).toBe(3);
    expect(above[1]?.x).toBe(3);
    expect(above[0]?.y).toBeLessThan(3.5);
    expect(above[1]?.y).toBeGreaterThan(3.5);
    const below = [body(3, 3.5), body(3, 3.5 + 5e-10)];
    resolveChefPushes(below, BIG);
    expect(below[0]?.y).toBe(3.5);
    expect(below[1]?.y).toBe(3.5 + 5e-10);
    expect(below[0]?.x).toBeLessThan(3);
    expect(below[1]?.x).toBeGreaterThan(3);
  });

  it("next to a wall the push leaves velocities alone and tile collision removes only the part into the wall", () => {
    const a = body(1.36, 1.5, { vx: -3, vy: 0.7 });
    const b = body(1.56, 1.5, { vx: 2, vy: -0.4 });
    resolveChefPushes([b, a], OPEN_WORLD);
    // a is pushed 0.05 toward -x, into the left wall, then put back at x = 1.35
    expect(a.x).toBeGreaterThanOrEqual(1.35 - 1e-12);
    expect(a.vx).toBe(0);
    expect(a.vy).toBe(0.7);
    expect([b.vx, b.vy]).toEqual([2, -0.4]);
  });
});
