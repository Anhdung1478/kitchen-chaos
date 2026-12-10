import { describe, expect, it } from "vitest";
import { createRng, type Rng } from "../rng";
import { LEVEL_OPEN } from "../testing/fixtures";
import { useFixtureContent } from "../testing/content";
import { resolveTileCollision } from "./collision";
import { facingVector } from "./facing";
import { TICK_DT, stepMovement, toMoveInput } from "./movement";
import type { ChefBody, CollisionWorld, MoveInput } from "./types";
import { createCollisionWorld, isSolid } from "./world";

useFixtureContent();

// Fixture tuning, restated for the hand-derived expectations below.
const R = 0.35;
const WALK = 4.2;
const DASH = 11;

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
  return toMoveInput(dash ? { mx, my, dash: true } : { mx, my });
}

function run(b: ChefBody, input: MoveInput, world: CollisionWorld, n: number): void {
  for (let i = 0; i < n; i++) stepMovement(b, input, world, TICK_DT);
}

/** Distance from (x, y) to tile (tx, ty), 0 when inside. Computed independently of collision.ts. */
function tileDistance(x: number, y: number, tx: number, ty: number): number {
  const dx = x < tx ? tx - x : x > tx + 1 ? x - tx - 1 : 0;
  const dy = y < ty ? ty - y : y > ty + 1 ? y - ty - 1 : 0;
  return Math.sqrt(dx * dx + dy * dy);
}

/** The smallest distance from the centre to any solid tile (outside the grid included). */
function clearance(b: ChefBody, world: CollisionWorld): number {
  let best = Infinity;
  for (let ty = Math.floor(b.y) - 2; ty <= Math.floor(b.y) + 2; ty++) {
    for (let tx = Math.floor(b.x) - 2; tx <= Math.floor(b.x) + 2; tx++) {
      if (isSolid(world, tx, ty)) best = Math.min(best, tileDistance(b.x, b.y, tx, ty));
    }
  }
  return best;
}

function expectFinite(b: ChefBody): void {
  for (const v of [b.x, b.y, b.vx, b.vy, b.facing, b.dashTicks, b.dashCooldownTicks]) {
    expect(Number.isFinite(v)).toBe(true);
  }
}

function sameBody(a: ChefBody, b: ChefBody): boolean {
  return (
    Object.is(a.x, b.x) &&
    Object.is(a.y, b.y) &&
    Object.is(a.vx, b.vx) &&
    Object.is(a.vy, b.vy) &&
    Object.is(a.facing, b.facing) &&
    Object.is(a.dashTicks, b.dashTicks) &&
    Object.is(a.dashCooldownTicks, b.dashCooldownTicks)
  );
}

const OPEN = worldFrom(LEVEL_OPEN.grid);

describe("resolveTileCollision: single calls", () => {
  it("leaves a chef that touches nothing bit-for-bit unchanged", () => {
    const b = body(2.5, 2.5, { vx: -3, vy: 1.25 });
    const before = { ...b };
    resolveTileCollision(b, OPEN);
    expect(sameBody(b, before)).toBe(true);
  });

  it("pushes out of a wall face and removes only the velocity into it", () => {
    const b = body(1.3, 1.5, { vx: -2, vy: 1 });
    resolveTileCollision(b, OPEN);
    expect(b.x).toBeCloseTo(1.35, 12);
    expect(b.y).toBe(1.5);
    expect(b.vx).toBe(0);
    expect(b.vy).toBe(1);
  });

  it("keeps a velocity that already points away from the contact", () => {
    const b = body(1.3, 1.5, { vx: 2, vy: -1 });
    resolveTileCollision(b, OPEN);
    expect(b.x).toBeCloseTo(1.35, 12);
    expect(b.vx).toBe(2);
    expect(b.vy).toBe(-1);
  });

  it("pushes away from a convex tile corner along the corner normal", () => {
    // Station C covers [3, 4) × [3, 4); its top-left corner is (3, 3).
    const b = body(2.8, 2.8, { vx: 1, vy: 1 });
    resolveTileCollision(b, OPEN);
    expect(b.x).toBeCloseTo(3 - R / Math.SQRT2, 12);
    expect(b.y).toBeCloseTo(3 - R / Math.SQRT2, 12);
    expect(Math.abs(b.vx)).toBeLessThan(1e-12);
    expect(Math.abs(b.vy)).toBeLessThan(1e-12);
  });

  it("pushes out of a concave corner on both axes", () => {
    const b = body(1.2, 1.3, { vx: -1, vy: -1 });
    resolveTileCollision(b, OPEN);
    expect(b.x).toBeCloseTo(1.35, 12);
    expect(b.y).toBeCloseTo(1.35, 12);
    expect(b.vx).toBe(0);
    expect(b.vy).toBe(0);
  });

  it("stops at the map edge, which counts as solid", () => {
    const strip = createCollisionWorld(3, 1, () => false);
    const b = body(1.5, 0.5);
    run(b, move(0, -1), strip, 60);
    expect(b.y).toBeCloseTo(0.35, 9);
    expect(b.vy).toBe(0);
  });

  describe("a centre inside a solid tile", () => {
    const pillar = worldFrom([".....", ".....", "..#..", ".....", "....."]);

    it.each([
      // [x, y, expected x, expected y]: across the nearest edge.
      [2.2, 2.5, 2 - R, 2.5],
      [2.9, 2.4, 3 + R, 2.4],
      [2.45, 2.1, 2.45, 2 - R],
      [2.55, 2.95, 2.55, 3 + R],
      // Ties go −x, +x, −y, +y: the exact centre leaves across −x.
      [2.5, 2.5, 2 - R, 2.5],
      // −y is nearer than the other three by 1e-9.
      [2.5, 2.5 - 1e-9, 2.5, 2 - R],
    ])("(%d, %d) → (%d, %d)", (x, y, ex, ey) => {
      const b = body(x, y);
      resolveTileCollision(b, pillar);
      expect(b.x).toBeCloseTo(ex, 12);
      expect(b.y).toBeCloseTo(ey, 12);
      expect(clearance(b, pillar)).toBeGreaterThanOrEqual(R - 1e-9);
    });

    it("leaves across the nearest edge that opens onto a free tile", () => {
      // The nearest edge of (2, 2) for x = 2.2 is −x, but (1, 2) is solid too: −y is the nearest open edge.
      const wall = worldFrom([".....", ".....", ".##..", ".....", "....."]);
      const b = body(2.2, 2.45);
      resolveTileCollision(b, wall);
      expect(b.x).toBeCloseTo(2.2, 12);
      expect(b.y).toBeCloseTo(2 - R, 12);
      expect(clearance(b, wall)).toBeGreaterThanOrEqual(R - 1e-9);
    });

    it("resolves in a later pass a tile that the first push reached", () => {
      // −y of (2, 2) is closed, so the chef leaves across −x (0.45) to x = 1.65, which touches
      // (1, 1): a tile outside the first pass's box (columns 2…2).
      const step = worldFrom([".....", ".##..", "..#..", "....."]);
      const b = body(2.45, 2.2);
      resolveTileCollision(b, step);
      expect(b.x).toBeCloseTo(2 - R, 12);
      expect(b.y).toBeCloseTo(2 + R, 12);
      expect(clearance(b, step)).toBeGreaterThanOrEqual(R - 1e-9);
    });

    it("is pushed into the map from a border wall", () => {
      const b = body(0.3, 3.5);
      resolveTileCollision(b, OPEN);
      expect(b.x).toBeCloseTo(1 + R, 12);
      expect(b.y).toBe(3.5);
    });

    it("with no open edge, leaves across the nearest edge and then out of that tile's open edge", () => {
      // A 3 × 3 block (3…5, 3…5): (4, 4) has no free neighbour. Its nearest edge is −x (0.2), into
      // (3, 4) at x = 3.65; (3, 4)'s only open edge is −x (0.65, onto the free (2, 4)): x = 2.65.
      const block = createCollisionWorld(9, 9, (x, y) => x >= 3 && x <= 5 && y >= 3 && y <= 5);
      const b = body(4.2, 4.5, { vx: 1, vy: 0.5 });
      resolveTileCollision(b, block);
      expect(b.x).toBeCloseTo(3 - R, 12);
      expect(b.y).toBe(4.5);
      expect(b.vx).toBe(0);
      expect(b.vy).toBe(0.5);
      expect(clearance(b, block)).toBeGreaterThanOrEqual(R - 1e-9);
    });

    it("stays finite deep inside a solid block", () => {
      const block = createCollisionWorld(9, 9, (x, y) => x >= 2 && x <= 6 && y >= 2 && y <= 6);
      const b = body(4.5, 4.5, { vx: 3, vy: -2 });
      for (let i = 0; i < 30; i++) {
        resolveTileCollision(b, block);
        expectFinite(b);
      }
    });
  });
});

describe("movement against walls (LEVEL_OPEN)", () => {
  it("stops at a wall: x = 1.35, vx = 0", () => {
    const b = body(2.5, 1.5);
    run(b, move(-1, 0), OPEN, 60);
    expect(b.x).toBeCloseTo(1.35, 9);
    expect(b.vx).toBe(0);
  });

  it("slides along a wall", () => {
    const b = body(2.5, 1.5);
    run(b, move(-Math.SQRT1_2, Math.SQRT1_2), OPEN, 60);
    expect(b.x).toBeCloseTo(1.35, 9);
    expect(b.y - 1.5).toBeGreaterThan(2);
  });

  it("comes to rest in a corner", () => {
    const b = body(2.5, 2.5);
    run(b, move(-1, -1), OPEN, 120);
    expect(b.x).toBeCloseTo(1.35, 9);
    expect(b.y).toBeCloseTo(1.35, 9);
  });

  it("stops at a station", () => {
    const b = body(1.5, 3.5);
    run(b, move(1, 0), OPEN, 60);
    expect(b.x).toBeCloseTo(2.65, 9);
  });

  it.each([
    ["walking", false],
    ["dashing", true],
  ])("does not jitter once wedged in a corner (%s)", (_name, dash) => {
    for (const [mx, my, cx, cy] of [
      [-1, -1, 1.35, 1.35],
      [1, -1, 5.65, 1.35],
      [-1, 1, 1.35, 5.65],
      [1, 1, 5.65, 5.65],
    ] as const) {
      const b = body(3.5, 2.5);
      run(b, move(mx, my, dash), OPEN, 120);
      expect(b.x).toBeCloseTo(cx, 9);
      expect(b.y).toBeCloseTo(cy, 9);
      for (let i = 0; i < 120; i++) {
        const before = { x: b.x, y: b.y };
        stepMovement(b, move(mx, my, dash), OPEN, TICK_DT);
        expect(Object.is(b.x, before.x) && Object.is(b.y, before.y)).toBe(true);
      }
    }
  });

  it("rests head-on against a convex corner without sliding off", () => {
    // A lone pillar at (5, 5); the chef walks exactly along the diagonal toward its corner (5, 5).
    const pillar = createCollisionWorld(11, 11, (x, y) => x === 5 && y === 5);
    const b = body(3.5, 3.5);
    run(b, move(1, 1), pillar, 120);
    const at = { x: b.x, y: b.y };
    expect(clearance(b, pillar)).toBeGreaterThanOrEqual(R - 1e-9);
    expect(Math.abs(b.x - b.y)).toBeLessThan(1e-12);
    run(b, move(1, 1), pillar, 120);
    expect(Math.abs(b.x - at.x)).toBeLessThan(1e-9);
    expect(Math.abs(b.y - at.y)).toBeLessThan(1e-9);
  });
});

describe("passes", () => {
  it("a slide along a wall at a non-representable coordinate takes one pass per tick", () => {
    // Column 3 is solid. At x = 4.35 (the double just above 4.35) the centre is 0.35 − 4e-17 from
    // the face x = 4: a contact whose push is below half an ulp of x, so it changes nothing.
    const x = 4.35;
    expect((x - 4) * (x - 4) < R * R).toBe(true);
    const wall = createCollisionWorld(8, 12, (tx) => tx === 3);
    let solidReads = 0;
    const counted = new Proxy(wall, {
      get(t, key, receiver) {
        if (key === "solid") solidReads++;
        return Reflect.get(t, key, receiver) as unknown;
      },
    });
    const b = body(x, 1.5);
    for (let t = 0; t < 100; t++) {
      solidReads = 0;
      stepMovement(b, move(0, 1), counted, TICK_DT);
      expect(b.x).toBe(x);
      // One pass reads `solid` once per tile of the box (all in the grid here).
      const tiles =
        (Math.floor(b.x + R) - Math.floor(b.x - R) + 1) *
        (Math.floor(b.y + R) - Math.floor(b.y - R) + 1);
      expect(solidReads, `tick ${t + 1}`).toBe(tiles);
    }
    expect(b.vy).toBe(WALK);
  });
});

describe("mirror symmetry", () => {
  it("mirrored across the diagonal, inputs give bit-for-bit mirrored motion", () => {
    // Reflection across x = y swaps the coordinates, which is exact in floating point, and the
    // facing table is exactly symmetric under f → 64 − f. (A left–right mirror x → W − x is not
    // exact in floating point: W − x rounds.)
    const rng = createRng(505);
    for (let w = 0; w < 40; w++) {
      const n = 5 + rng.int(8);
      const solid = new Set<number>();
      for (let y = 0; y < n; y++) {
        for (let x = 0; x <= y; x++) {
          if (rng.next() < 0.25) {
            solid.add(y * n + x);
            solid.add(x * n + y);
          }
        }
      }
      const world = createCollisionWorld(n, n, (x, y) => solid.has(y * n + x));
      const start = randomStart(rng, world);
      if (start === null) continue;
      const a = { ...start };
      const m = body(start.y, start.x, { facing: (64 - start.facing + 256) % 256 });
      for (let t = 0; t < 300; t++) {
        const inA = randomInput(rng);
        stepMovement(a, inA, world, TICK_DT);
        stepMovement(m, { mx: inA.my, my: inA.mx, dash: inA.dash }, world, TICK_DT);
        const ok =
          Object.is(a.x, m.y) &&
          Object.is(a.y, m.x) &&
          Object.is(a.vx, m.vy) &&
          Object.is(a.vy, m.vx) &&
          m.facing === (64 - a.facing + 256) % 256 &&
          a.dashTicks === m.dashTicks &&
          a.dashCooldownTicks === m.dashCooldownTicks;
        expect(ok, `world ${w}, tick ${t + 1}`).toBe(true);
      }
    }
  });
});

describe("G9 at a convex corner", () => {
  it("a dash straight at a tile corner stays against it instead of bouncing off", () => {
    // Pillar (5, 5). Dashing along a diagonal facing at one of its corners: the corner normal is
    // not axis-aligned, so removing it from v leaves ~1e-15 tiles/s, which must count as zero.
    for (const [facing, sx, sy, cx, cy] of [
      [32, 4.3, 4.3, 5, 5],
      [96, 6.7, 4.3, 6, 5],
      [160, 6.7, 6.7, 6, 6],
      [224, 4.3, 6.7, 5, 6],
    ] as const) {
      const pillar = createCollisionWorld(11, 11, (x, y) => x === 5 && y === 5);
      const b = body(sx, sy, { facing });
      let touched = false;
      for (let t = 1; t <= 9; t++) {
        stepMovement(b, move(0, 0, t === 1), pillar, TICK_DT);
        const dist = Math.sqrt((b.x - cx) * (b.x - cx) + (b.y - cy) * (b.y - cy));
        if (dist < R + 1e-9) touched = true;
        if (touched) expect(dist, `facing ${facing}, tick ${t}`).toBeLessThan(R + 1e-9);
        expect(Math.abs(Math.abs(b.x - cx) - Math.abs(b.y - cy))).toBeLessThan(1e-12);
      }
      expect(touched).toBe(true);
    }
  });
});

/** A corridor two tiles wide and `len` long, walled all round, along x (horizontal) or y. */
function corridor(len: number, horizontal: boolean): CollisionWorld {
  const w = horizontal ? len + 2 : 4;
  const h = horizontal ? 4 : len + 2;
  return createCollisionWorld(w, h, (x, y) => x === 0 || y === 0 || x === w - 1 || y === h - 1);
}

describe("walls made of many tiles: no snag on the seams", () => {
  // Each case: walk along one of the four walls in both directions, either exactly along it or
  // pressing into it at 45°. [name, horizontal, along (±1), into (±1)]
  const cases = [
    ["top wall", true, 1, -1],
    ["top wall", true, -1, -1],
    ["bottom wall", true, 1, 1],
    ["bottom wall", true, -1, 1],
    ["left wall", false, 1, -1],
    ["left wall", false, -1, -1],
    ["right wall", false, 1, 1],
    ["right wall", false, -1, 1],
  ] as const;

  /** Starts touching the wall, 2 tiles from the far end of travel. */
  function start(horizontal: boolean, along: number, into: number, len: number): ChefBody {
    const a = along > 0 ? 1.5 : len + 0.5;
    const n = into < 0 ? 1 + R : 3 - R;
    return horizontal ? body(a, n) : body(n, a);
  }

  it.each(cases)(
    "%s (horizontal: %s), along %d, into %d: keeps the full speed",
    (_n, horizontal, along, into) => {
      const len = 24;
      const world = corridor(len, horizontal);
      for (const press of [0, 1]) {
        const mAlong = press === 0 ? along : along * Math.SQRT1_2;
        const mInto = press === 0 ? 0 : into * Math.SQRT1_2;
        const input = horizontal ? move(mAlong, mInto) : move(mInto, mAlong);
        const tangent = (horizontal ? input.mx : input.my) * WALK;
        const b = start(horizontal, along, into, len);
        const wallCoord = horizontal ? b.y : b.x;
        // Reach full speed (a slide approaches it geometrically), then 3+ seams at full speed.
        for (let t = 0; t < 300; t++) {
          const prev = horizontal ? b.x : b.y;
          stepMovement(b, input, world, TICK_DT);
          const v = horizontal ? b.vx : b.vy;
          const step = (horizontal ? b.x : b.y) - prev;
          expect(Math.abs((horizontal ? b.y : b.x) - wallCoord)).toBeLessThan(1e-9);
          if (t >= 120) {
            expect(Math.abs(v - tangent), `speed at tick ${t + 1}`).toBeLessThan(1e-9);
            expect(Math.abs(step - tangent * TICK_DT), `step at tick ${t + 1}`).toBeLessThan(1e-9);
          }
          const pos = horizontal ? b.x : b.y;
          if (along > 0 ? pos > len - 1 : pos < 2) break;
        }
      }
    },
  );

  it.each(cases)(
    "%s (horizontal: %s), along %d, into %d: a dash slides at full dash speed",
    (_n, horizontal, along, into) => {
      const len = 24;
      const world = corridor(len, horizontal);
      const mAlong = along * Math.SQRT1_2;
      const mInto = into * Math.SQRT1_2;
      // Start at every offset within a tile so the seams fall on every phase of the dash.
      for (let k = 0; k < 12; k++) {
        const b = start(horizontal, along, into, len);
        if (horizontal) b.x += along * (k / 12);
        else b.y += along * (k / 12);
        const dashIn = horizontal ? move(mAlong, mInto, true) : move(mInto, mAlong, true);
        const hold = horizontal ? move(mAlong, mInto) : move(mInto, mAlong);
        for (let t = 0; t < 9; t++) {
          const prev = horizontal ? b.x : b.y;
          stepMovement(b, t === 0 ? dashIn : hold, world, TICK_DT);
          const step = (horizontal ? b.x : b.y) - prev;
          // The first tick moves at 45°; from the second the wall has removed the normal part.
          const expected = t === 0 ? DASH * Math.SQRT1_2 * TICK_DT : DASH * TICK_DT;
          expect(Math.abs(step - along * expected), `offset ${k}, dash tick ${t + 1}`).toBeLessThan(
            1e-9,
          );
          expect(clearance(b, world)).toBeGreaterThanOrEqual(R - 1e-9);
        }
      }
    },
  );
});

describe("closed diagonal gaps", () => {
  // Solid (2, 2) and (3, 3) touch only at the point (3, 3): no circle can pass between them.
  const gap = createCollisionWorld(6, 6, (x, y) => (x === 2 && y === 2) || (x === 3 && y === 3));

  it.each([
    ["walking", false],
    ["dashing", true],
  ])("cannot be crossed (%s)", (_name, dash) => {
    // From the free tile (3, 2) toward the free tile (2, 3), and the other way round.
    for (const [sx, sy, mx, my] of [
      [3.5, 2.5, -1, 1],
      [2.5, 3.5, 1, -1],
      [3, 2.4, -1, 1],
      [3.6, 2, -1, 1],
    ] as const) {
      const b = body(sx, sy);
      const side = Math.sign(sx - sy);
      for (let t = 0; t < 240; t++) {
        stepMovement(b, move(mx, my, dash && t % 40 === 0), gap, TICK_DT);
        expect(Math.sign(b.x - b.y)).toBe(side);
        expect(clearance(b, gap)).toBeGreaterThanOrEqual(R - 1e-9);
      }
    }
  });
});

/** A random grid; `fill` is the chance that a tile is solid. */
function randomWorld(rng: Rng, fill: number): CollisionWorld {
  const w = 4 + rng.int(9);
  const h = 4 + rng.int(9);
  return createCollisionWorld(w, h, () => rng.next() < fill);
}

function freeTiles(world: CollisionWorld): [number, number][] {
  const out: [number, number][] = [];
  for (let y = 0; y < world.height; y++) {
    for (let x = 0; x < world.width; x++) if (!isSolid(world, x, y)) out.push([x, y]);
  }
  return out;
}

/** A free starting point: a tile centre, a tile edge midpoint or a tile corner, without overlap. */
function randomStart(rng: Rng, world: CollisionWorld): ChefBody | null {
  const tiles = freeTiles(world);
  for (let attempt = 0; attempt < 20 && tiles.length > 0; attempt++) {
    const [tx, ty] = tiles[rng.int(tiles.length)] ?? [0, 0];
    const kind = rng.int(3);
    const b =
      kind === 0
        ? body(tx + 0.5, ty + 0.5)
        : kind === 1
          ? body(tx, ty + 0.5)
          : body(tx, ty, { facing: rng.int(256) });
    if (clearance(b, world) >= R) return b;
  }
  return null;
}

const DIRECTIONS: readonly (readonly [number, number])[] = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

function randomInput(rng: Rng): MoveInput {
  const pick = rng.int(4);
  const dash = rng.next() < 0.08;
  if (pick === 0) return move(rng.next() * 2 - 1, rng.next() * 2 - 1, dash);
  const [mx, my] = DIRECTIONS[rng.int(DIRECTIONS.length)] ?? [0, 0];
  return move(mx, my, dash);
}

/**
 * The largest centre displacement in one tick. The integration moves L = dashSpeed × dt at most.
 * A face push only takes back the part of the move into the face, so it never lengthens the step.
 * A push off a tile corner P moves the centre radially back onto the circle of radius r around P;
 * the farthest that can be from the start c (|c − P| ≥ r, |move| ≤ L) is the chord of angle φ with
 * sin φ = L / r, i.e. r·sqrt(2 − 2·sqrt(1 − (L/r)²)) = 0.19054 for L = 11/60 (1.04 L). And with
 * L < r the step stays shorter than 2r, so it cannot cross a tile between two clear positions.
 */
const STEP_BOUND = (() => {
  const q = (DASH * TICK_DT) / R;
  return R * Math.sqrt(2 - 2 * Math.sqrt(1 - q * q)) + 1e-12;
})();

describe("collision properties over random grids", () => {
  it.each([
    ["open", 0.08, 101],
    ["cluttered", 0.4, 202],
  ])("%s grids: no overlap, no tunnelling, finite, bounded speed", (_name, fill, seed) => {
    const rng = createRng(seed);
    let worlds = 0;
    while (worlds < 80) {
      const world = randomWorld(rng, fill);
      const b = randomStart(rng, world);
      if (b === null) continue;
      worlds++;
      let input = randomInput(rng);
      for (let t = 0; t < 300; t++) {
        if (rng.next() < 0.1) input = randomInput(rng);
        const px = b.x;
        const py = b.y;
        stepMovement(b, input, world, TICK_DT);
        expectFinite(b);
        expect(clearance(b, world)).toBeGreaterThanOrEqual(R - 1e-9);
        const dx = b.x - px;
        const dy = b.y - py;
        expect(Math.sqrt(dx * dx + dy * dy)).toBeLessThanOrEqual(STEP_BOUND);
        const speed = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
        expect(speed).toBeLessThanOrEqual(DASH * (1 + 1e-12));
        if (b.dashTicks === 0) expect(speed).toBeLessThanOrEqual(WALK * (1 + 1e-12));
        expect(isSolid(world, Math.floor(b.x), Math.floor(b.y))).toBe(false);
      }
    }
  });

  it("a held direction ends either moving or exactly at rest, never creeping", () => {
    const rng = createRng(303);
    let worlds = 0;
    let rested = 0;
    while (worlds < 120) {
      const world = randomWorld(rng, 0.3);
      const b = randomStart(rng, world);
      if (b === null) continue;
      worlds++;
      const [mx, my] = DIRECTIONS[1 + rng.int(DIRECTIONS.length - 1)] ?? [1, 0];
      const input = move(mx, my, rng.next() < 0.5);
      run(b, input, world, 600);
      for (let t = 0; t < 20; t++) {
        const px = b.x;
        const py = b.y;
        stepMovement(b, input, world, TICK_DT);
        const d = Math.abs(b.x - px) + Math.abs(b.y - py);
        if (d < 1e-6) {
          expect(d).toBe(0);
          if (t === 19) rested++;
        }
      }
    }
    expect(rested).toBeGreaterThan(60);
  });

  it("a chef that starts inside a solid tile next to a free one is pushed out in one tick", () => {
    const rng = createRng(404);
    let cases = 0;
    while (cases < 300) {
      const world = randomWorld(rng, 0.3);
      const tx = rng.int(world.width);
      const ty = rng.int(world.height);
      if (!isSolid(world, tx, ty)) continue;
      const open = [
        [tx - 1, ty],
        [tx + 1, ty],
        [tx, ty - 1],
        [tx, ty + 1],
      ].some(([x, y]) => !isSolid(world, x ?? -1, y ?? -1));
      if (!open) continue;
      cases++;
      const b = body(tx + 0.05 + rng.next() * 0.9, ty + 0.05 + rng.next() * 0.9, {
        facing: rng.int(256),
      });
      stepMovement(b, randomInput(rng), world, TICK_DT);
      expectFinite(b);
      expect(isSolid(world, Math.floor(b.x), Math.floor(b.y))).toBe(false);
      for (let t = 0; t < 30; t++) {
        stepMovement(b, randomInput(rng), world, TICK_DT);
        expectFinite(b);
      }
    }
  });

  it("stays finite for zero input, opposite keys and every facing at a wall", () => {
    for (let f = 0; f < 256; f += 1) {
      const b = body(1.35, 1.35, { facing: f });
      const v = facingVector(f);
      for (let t = 0; t < 60; t++) {
        const input =
          t % 3 === 0 ? move(0, 0, true) : t % 3 === 1 ? move(1 - 1, -1 + 1) : move(v.x, v.y);
        stepMovement(b, input, OPEN, TICK_DT);
        expectFinite(b);
        expect(clearance(b, OPEN)).toBeGreaterThanOrEqual(R - 1e-9);
      }
    }
  });
});
