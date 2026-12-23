import { listLevels } from "@kc/game-content";
import { beforeEach, describe, expect, it } from "vitest";
import { setContentSource } from "../content";
import { isWalkableTile, loadLevel, stationAt, type LevelRuntime } from "../level";
import { facingVector, isSolid, type ChefBody } from "../physics";
import { createRng, type Rng } from "../rng";
import { useFixtureContent } from "../testing/content";
import { LEVEL_KITCHEN } from "../testing/fixtures";
import { findDropTile, findFireTarget, findTarget } from "./targeting";
import type { Target, TargetCandidates } from "./types";

useFixtureContent();

function body(x: number, y: number, facing: number): ChefBody {
  return { x, y, vx: 0, vy: 0, facing, dashTicks: 0, dashCooldownTicks: 0 };
}
const st = (id: number, x: number, y: number) => ({ id, x, y });
const fl = (id: number, tx: number, ty: number) => ({ id, tx, ty });
const stations = (...s: { id: number; x: number; y: number }[]): TargetCandidates => ({
  stations: s,
  floorItems: [],
});
const station = (stationId: number): Target => ({ kind: "station", stationId });
const floorItem = (itemId: number): Target => ({ kind: "floorItem", itemId });
const DEG = Math.PI / 180;

describe("findTarget: range and cone", () => {
  it("uses the LEVEL_KITCHEN stations: station 9 ahead, nothing at the side or at 1.5 tiles", () => {
    const level = loadLevel(LEVEL_KITCHEN, 2);
    const c: TargetCandidates = { stations: level.stations, floorItems: [] };
    expect(findTarget(body(2.5, 3.5, 128), c)).toEqual(station(9));
    expect(findTarget(body(2.5, 3.5, 64), c)).toBeNull();
    expect(findTarget(body(3.0, 3.5, 128), c)).toBeNull();
  });

  it("keeps a candidate at distance 1.1 and drops one at 1.1001", () => {
    const c = stations(st(1, 3, 2));
    expect(findTarget(body(2.4, 2.5, 0), c)).toEqual(station(1));
    expect(findTarget(body(2.3999, 2.5, 0), c)).toBeNull();
  });

  it("keeps a candidate at exactly 60 degrees and drops one at 61", () => {
    const at = (deg: number) => {
      const d = 1;
      return body(3.5 - d * Math.cos(deg * DEG), 3.5 - d * Math.sin(deg * DEG), 0);
    };
    const c = stations(st(1, 3, 3));
    expect(findTarget(at(60), c)).toEqual(station(1));
    expect(findTarget(at(-60), c)).toEqual(station(1));
    expect(findTarget(at(61), c)).toBeNull();
    expect(findTarget(at(-61), c)).toBeNull();
  });

  it("takes the range argument", () => {
    const c = stations(st(1, 5, 2));
    expect(findTarget(body(2.5, 2.5, 0), c)).toBeNull();
    expect(findTarget(body(2.5, 2.5, 0), c, 3)).toEqual(station(1));
    expect(findTarget(body(2.5, 2.5, 0), c, 1.9)).toBeNull();
  });

  it("accepts a floor item under the chef, whatever the facing", () => {
    for (const f of [0, 64, 128, 192, 77]) {
      expect(findTarget(body(2.5, 2.5, f), { stations: [], floorItems: [fl(4, 2, 2)] })).toEqual(
        floorItem(4),
      );
    }
  });

  it("returns null for no candidates", () => {
    expect(findTarget(body(1, 1, 0), { stations: [], floorItems: [] })).toBeNull();
  });
});

describe("findTarget: tie-breaks (range 3)", () => {
  const b = body(2.5, 2.5, 0);
  it("nearer wins at the same angle (nearer has the higher id)", () => {
    expect(findTarget(b, stations(st(1, 5, 2), st(2, 3, 2)), 3)).toEqual(station(2));
  });
  it("a smaller angle beats a smaller distance", () => {
    expect(findTarget(b, stations(st(2, 3, 3), st(1, 4, 2)), 3)).toEqual(station(1));
    expect(findTarget(b, stations(st(1, 3, 3), st(2, 4, 2)), 3)).toEqual(station(2));
  });
  it("a station beats a floor item at the same point, in either list order", () => {
    const c = { stations: [st(9, 3, 2)], floorItems: [fl(1, 3, 2)] };
    expect(findTarget(b, c, 3)).toEqual(station(9));
  });
  it("a floor item that is better aligned or nearer beats a station", () => {
    const c = { stations: [st(1, 4, 2)], floorItems: [fl(7, 3, 2)] };
    expect(findTarget(b, c, 3)).toEqual(floorItem(7));
  });
  it("the lower id wins at the same point, whatever the list order", () => {
    expect(findTarget(b, stations(st(5, 3, 2), st(3, 3, 2)), 3)).toEqual(station(3));
    expect(findTarget(b, stations(st(3, 3, 2), st(5, 3, 2)), 3)).toEqual(station(3));
    const items = { stations: [], floorItems: [fl(8, 3, 2), fl(2, 3, 2)] };
    expect(findTarget(b, items, 3)).toEqual(floorItem(2));
  });
});

describe("findTarget: corner at exactly 45 degrees", () => {
  // Chef pressed into the corner of tile (1,1): counters at (1,0) to the north and (0,1) to the west,
  // facing the diagonal 160 (up-left). Both are at the same angle and distance: the lower id decides.
  const chef = body(1.35, 1.35, 160);
  it("picks the lower station id, whichever counter holds it", () => {
    expect(findTarget(chef, stations(st(1, 1, 0), st(2, 0, 1)))).toEqual(station(1));
    expect(findTarget(chef, stations(st(2, 1, 0), st(1, 0, 1)))).toEqual(station(1));
  });
  it("picks the counter that is faced when the facing is not diagonal", () => {
    const c = stations(st(1, 1, 0), st(2, 0, 1));
    expect(findTarget(body(1.35, 1.35, 128), c)).toEqual(station(2));
    expect(findTarget(body(1.35, 1.35, 192), c)).toEqual(station(1));
    expect(findTarget(body(1.35, 1.35, 150), c)).toEqual(station(2));
    expect(findTarget(body(1.35, 1.35, 170), c)).toEqual(station(1));
  });
});

describe("findFireTarget", () => {
  const onStation = (id: number) => ({ kind: "station", id });
  const onTile = (x: number, y: number) => ({ kind: "tile", x, y });
  it("reaches 1.9 tiles ahead and not 2.1, a station and a tile alike", () => {
    expect(findFireTarget(body(2.6, 2.5, 0), [st(7, 4, 2)], [])).toEqual(onStation(7));
    expect(findFireTarget(body(2.4, 2.5, 0), [st(7, 4, 2)], [])).toBeNull();
    expect(findFireTarget(body(2.6, 2.5, 0), [], [{ x: 4, y: 2 }])).toEqual(onTile(4, 2));
    expect(findFireTarget(body(2.4, 2.5, 0), [], [{ x: 4, y: 2 }])).toBeNull();
  });
  it("ignores stations that are not in the list and picks by the same order", () => {
    const b = body(2.5, 2.5, 0);
    expect(findFireTarget(b, [], [])).toBeNull();
    expect(findFireTarget(b, [st(8, 4, 2), st(3, 3, 3)], [])).toEqual(onStation(8));
    expect(findFireTarget(b, [st(8, 3, 2), st(3, 3, 2)], [])).toEqual(onStation(3));
  });
  it("angle, then distance, then a station before a tile, then row by row", () => {
    const b = body(2.5, 2.5, 0);
    // The tile is straight ahead, the station is not.
    expect(findFireTarget(b, [st(1, 3, 3)], [{ x: 4, y: 2 }])).toEqual(onTile(4, 2));
    // Both straight ahead: the nearer one.
    expect(findFireTarget(b, [st(1, 4, 2)], [{ x: 3, y: 2 }])).toEqual(onTile(3, 2));
    // The same angle and distance, up and down of the facing.
    expect(findFireTarget(b, [st(1, 3, 3)], [{ x: 3, y: 1 }])).toEqual(onStation(1));
    const [up, down] = [
      { x: 3, y: 1 },
      { x: 3, y: 3 },
    ];
    expect(findFireTarget(b, [], [up, down])).toEqual(onTile(3, 1));
    expect(findFireTarget(b, [], [down, up])).toEqual(onTile(3, 1));
  });
});

describe("findDropTile", () => {
  const b = body(2.5, 2.5, 64);
  it("drops in front when free", () => {
    expect(findDropTile(b, () => true)).toEqual({ x: 2, y: 3 });
  });
  it("falls back to the chef's own tile", () => {
    expect(findDropTile(b, (x, y) => !(x === 2 && y === 3))).toEqual({ x: 2, y: 2 });
  });
  it("is null when neither is free", () => {
    expect(findDropTile(b, () => false)).toBeNull();
  });
  it("uses the tile containing centre + facing x dropReach, also for negative reach and the edge", () => {
    expect(findDropTile(body(2.5, 2.5, 0), () => true)).toEqual({ x: 3, y: 2 });
    expect(findDropTile(body(2.5, 2.5, 128), () => true)).toEqual({ x: 1, y: 2 });
    expect(findDropTile(body(2.5, 2.5, 192), () => true)).toEqual({ x: 2, y: 1 });
    expect(findDropTile(body(0.1, 0.1, 160), () => true)).toEqual({ x: -1, y: -1 });
  });
  it("asks isFree at most for the front tile and the own tile", () => {
    const asked: string[] = [];
    findDropTile(b, (x, y) => {
      asked.push(`${x},${y}`);
      return false;
    });
    expect(asked).toEqual(["2,3", "2,2"]);
  });
});

// ---- real levels ------------------------------------------------------------------------------

function shuffled<T>(list: readonly T[], rng: Rng): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    const t = a[i] as T;
    a[i] = a[j] as T;
    a[j] = t;
  }
  return a;
}

const REAL = listLevels({ includeTest: true });
const R = 0.35; // tuning().chefRadius

/** The chef's centre is at least R from every solid tile and inside the map (the collision code's reach). */
function reachable(level: LevelRuntime, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x > level.width || y > level.height) return false;
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  for (let ty = cy - 1; ty <= cy + 1; ty++) {
    for (let tx = cx - 1; tx <= cx + 1; tx++) {
      if (!isSolid(level.world, tx, ty)) continue;
      const nx = Math.min(Math.max(x, tx), tx + 1);
      const ny = Math.min(Math.max(y, ty), ty + 1);
      const dx = x - nx;
      const dy = y - ny;
      if (Math.sqrt(dx * dx + dy * dy) < R - 1e-12) return false;
    }
  }
  return true;
}

describe.each(REAL.map((l) => [l.id, l] as const))("real level %s", (_id, def) => {
  beforeEach(() => {
    setContentSource(null);
  });

  it("targets a counter pressed against squarely, never one faced along, at every position", () => {
    const level = loadLevel(def, 2);
    // [dx, dy, facing toward the station]: the chef stands on the side (dx, dy) of the station tile.
    const sides = [
      [0, -1, 64],
      [0, 1, 192],
      [-1, 0, 0],
      [1, 0, 128],
    ] as const;
    let squareChecks = 0;
    let parallelChecks = 0;
    for (const s of level.stations) {
      const all: TargetCandidates = { stations: level.stations, floorItems: [] };
      for (const [dx, dy, facing] of sides) {
        if (!isWalkableTile(level, s.x + dx, s.y + dy)) continue;
        for (let i = 1; i < 100; i++) {
          const t = i / 100;
          // Pressed to the face: the chef's centre is exactly R from it, t along it.
          const x = dx === 0 ? s.x + t : dx < 0 ? s.x - R : s.x + 1 + R;
          const y = dy === 0 ? s.y + t : dy < 0 ? s.y - R : s.y + 1 + R;
          if (!reachable(level, x, y)) continue;
          expect(findTarget(body(x, y, facing), all), `${s.id} at ${x},${y}`).toEqual(
            station(s.id),
          );
          squareChecks++;
          // Facing along the counter (both ways) from where its centre is not within 0.1 ahead or behind.
          for (const along of [facing + 64, facing - 64]) {
            const v = facingVector(along);
            const ahead = ((s.x + 0.5 - x) * v.x + (s.y + 0.5 - y) * v.y) * 1;
            if (ahead > 0.4) continue; // the counter is still ahead: its angle can be inside the cone
            expect(findTarget(body(x, y, along), all)).not.toEqual(station(s.id));
            parallelChecks++;
          }
        }
      }
    }
    expect(squareChecks).toBeGreaterThan(100);
    expect(parallelChecks).toBeGreaterThan(100);
  });

  it("is a valid, stable, order-independent and best choice for random positions and all 256 facings", () => {
    const level = loadLevel(def, 2);
    const rng = createRng(8081);
    const floor: { id: number; tx: number; ty: number }[] = [];
    for (let i = 1; i <= 12; i++) {
      floor.push({ id: 100 + i, tx: rng.int(level.width), ty: rng.int(level.height) });
    }
    // Two of them on a station tile and two on the same tile, to force exact ties.
    const s0 = level.stations[0];
    if (s0 === undefined) throw new Error("no stations");
    floor.push(
      { id: 200, tx: s0.x, ty: s0.y },
      { id: 201, tx: floor[0]?.tx ?? 0, ty: floor[0]?.ty ?? 0 },
    );
    const cands: TargetCandidates = { stations: level.stations, floorItems: floor };
    const shuf: TargetCandidates = {
      stations: shuffled(level.stations, rng),
      floorItems: shuffled(floor, rng),
    };

    const points = [
      ...level.stations.slice(0, 6).map((s) => [s.x + 0.5, s.y + 0.5] as const),
      ...Array.from(
        { length: 60 },
        () => [rng.next() * level.width, rng.next() * level.height] as const,
      ),
    ];
    for (const [x, y] of points) {
      for (let f = 0; f < 256; f++) {
        const b = body(x, y, f);
        for (const range of [1.1, 2, 3]) {
          const got = findTarget(b, cands, range);
          expect(findTarget(b, cands, range)).toEqual(got);
          expect(findTarget(b, shuf, range)).toEqual(got);
          const v = facingVector(f);
          const score = (px: number, py: number) => {
            const ddx = px + 0.5 - x;
            const ddy = py + 0.5 - y;
            const d = Math.sqrt(ddx * ddx + ddy * ddy);
            return { d, cos: d < 1e-9 ? 1 : (v.x * ddx + v.y * ddy) / d };
          };
          const valid = (sc: { d: number; cos: number }) =>
            sc.d <= range + 1e-9 && sc.cos >= 0.5 - 1e-9;
          const all = [
            ...level.stations.map((s) => ({ t: station(s.id), ...score(s.x, s.y) })),
            ...floor.map((i) => ({ t: floorItem(i.id), ...score(i.tx, i.ty) })),
          ].filter(valid);
          if (got === null) {
            expect(all.filter((a) => a.d <= range - 1e-6 && a.cos >= 0.5 + 1e-6)).toEqual([]);
            continue;
          }
          const mine = all.find((a) => JSON.stringify(a.t) === JSON.stringify(got));
          expect(mine, "result is a valid candidate").toBeDefined();
          for (const a of all) expect(a.cos).toBeLessThanOrEqual((mine?.cos ?? 0) + 1e-6);
        }
      }
    }
  }, 30_000); // ~3 s alone, more on a busy machine

  it("drops only on free, in-bounds floor tiles", () => {
    const level = loadLevel(def, 2);
    const rng = createRng(77);
    const free = (x: number, y: number) =>
      isWalkableTile(level, x, y) && stationAt(level, x, y) === null;
    for (let i = 0; i < 400; i++) {
      const x = rng.next() * level.width;
      const y = rng.next() * level.height;
      for (let f = 0; f < 256; f += 3) {
        const t = findDropTile(body(x, y, f), free);
        if (t !== null) expect(free(t.x, t.y)).toBe(true);
      }
    }
  });
});

describe("symmetry", () => {
  // A 7x7 ring of counters plus a few inner counters, invariant under both mirrors and the transpose.
  const N = 7;
  const tiles: [number, number][] = [];
  const ringOrInner = (x: number, y: number) =>
    x === 0 ||
    y === 0 ||
    x === N - 1 ||
    y === N - 1 ||
    (x === 3 && (y === 2 || y === 4)) ||
    (y === 3 && (x === 2 || x === 4));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (ringOrInner(x, y)) tiles.push([x, y]);
  const cands: TargetCandidates = {
    stations: tiles.map(([x, y], i) => ({ id: i + 1, x, y })),
    floorItems: [],
  };
  const tileOf = (t: Target | null) => {
    if (t === null || t.kind !== "station") return null;
    const s = cands.stations.find((c) => c.id === t.stationId);
    return s === undefined ? null : [s.x, s.y];
  };
  const maps = {
    mirrorX: (x: number, y: number, f: number) => [N - x, y, (128 - f + 256) % 256] as const,
    mirrorY: (x: number, y: number, f: number) => [x, N - y, (256 - f) % 256] as const,
    transpose: (x: number, y: number, f: number) => [y, x, (64 - f + 256) % 256] as const,
  };
  const tileMaps = {
    mirrorX: (t: number[] | null) => (t === null ? null : [N - 1 - (t[0] ?? 0), t[1]]),
    mirrorY: (t: number[] | null) => (t === null ? null : [t[0], N - 1 - (t[1] ?? 0)]),
    transpose: (t: number[] | null) => (t === null ? null : [t[1], t[0]]),
  };

  it.each(Object.keys(maps) as (keyof typeof maps)[])(
    "%s picks the mirrored target for all 256 facings (cardinals and diagonals included)",
    (name) => {
      const rng = createRng(5);
      let hits = 0;
      for (let i = 0; i < 40; i++) {
        const x = 1 + rng.next() * 5;
        const y = 1 + rng.next() * 5;
        for (let f = 0; f < 256; f++) {
          const [mx, my, mf] = maps[name](x, y, f);
          const a = tileOf(findTarget(body(x, y, f), cands, 2.5));
          const b = tileOf(findTarget(body(mx, my, mf), cands, 2.5));
          expect(b).toEqual(tileMaps[name](a));
          if (a !== null) hits++;
        }
      }
      expect(hits).toBeGreaterThan(500);
    },
  );
});
