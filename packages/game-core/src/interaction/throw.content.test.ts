// Missed throws on the stages of the game (contracts §5.7): wherever one ends, over water, sky, lava or
// floor, the ingredient gets to a free counter on that side, and a chef can reach that counter.
import { CHAPTERS, getLevel } from "@kc/game-content";
import { PLAYER_COUNTS, type PlayerCount } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { loadLevel, type LevelRuntime } from "../level";
import type { MatchState, Slot } from "../match";
import { destroyItem, nearestCounter } from "../items";
import { give, ingredientInit, putOn } from "../testing/items";
import { newMatch, placeChef } from "../testing/match";
import { resolveThrow, stepFlights } from "./throw";

const STAGES = CHAPTERS.flatMap((c) => c.stages);
const SIDES = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
] as const;
/** Right, down, left and up. */
const FACINGS = [0, 64, 128, 192];

const isDry = (level: LevelRuntime, x: number, y: number): boolean => {
  const i = y * level.width + x;
  if (x < 0 || y < 0 || x >= level.width || y >= level.height) return false;
  return level.stationIdAt[i] === 0 && ["floor", "road"].includes(level.tiles[i] ?? "");
};

/** The tiles chefs can come to from the spawns of `players` chefs, planks and gangplank included. */
function reached(level: LevelRuntime, players: number): Set<string> {
  const comesAndGoes = level.dynamicTiles.map(({ pos }) => `${pos.x},${pos.y}`);
  const todo = level.spawns.slice(0, players).map((s) => [s.x, s.y] as const);
  const seen = new Set(todo.map(String));
  for (let at = todo.pop(); at !== undefined; at = todo.pop()) {
    for (const [dx, dy] of SIDES) {
      const next = [at[0] + dx, at[1] + dy] as const;
      if (seen.has(String(next))) continue;
      if (!isDry(level, ...next) && !comesAndGoes.includes(String(next))) continue;
      seen.add(String(next));
      todo.push(next);
    }
  }
  return seen;
}

describe.each(STAGES)("%s", (id) => {
  it("every counter a missed throw can go to is within reach of the chefs who play, at 1 to 4 players", () => {
    for (const n of PLAYER_COUNTS) {
      const level = loadLevel(getLevel(id), n);
      const tiles = reached(level, n);
      const left = level.stations.filter((s) => s.type === "counter");
      let found = 0;
      // Take the nearest one away, again and again, until there is none.
      for (;;) {
        const s = nearestCounter(level, 0, 0, (c) => left.includes(c));
        if (s === null) break;
        left.splice(left.indexOf(s), 1);
        found += 1;
        const near = SIDES.some(([dx, dy]) => tiles.has(`${s.x + dx},${s.y + dy}`));
        expect(near, `${n} players: counter ${s.id} at (${s.x},${s.y})`).toBe(true);
      }
      expect(found, `${n} players: counters`).toBeGreaterThanOrEqual(3);
    }
  });
});

/** Row-major: which part of the kitchen each floor tile is in, roads, planks and water between them. */
function parts(level: LevelRuntime): number[] {
  const part = level.tiles.map((t, i) => (t === "floor" && level.stationIdAt[i] === 0 ? i + 1 : 0));
  for (let changed = true; changed;) {
    changed = false;
    part.forEach((p, i) => {
      if (p === 0) return;
      const x = i % level.width;
      for (const j of [i - level.width, i + level.width, x > 0 ? i - 1 : -1, i + 1]) {
        const q = part[j] ?? 0;
        if (q > p && (j !== i + 1 || x + 1 < level.width)) {
          part[j] = p;
          changed = true;
        }
      }
    });
  }
  return part;
}

interface Miss {
  from: string;
  /** The part it was thrown from, the one the miss belongs to, and one beside its counter. */
  own: number;
  side: number;
  sides: number[];
  /** The last floor under its flight. */
  floor: { x: number; y: number };
  hop: number;
  counter: { x: number; y: number };
}

const RICE = ingredientInit("rice");
const ALL_SLOTS: readonly Slot[] = [0, 1, 2, 3];

/** One chef throws rice from every tile in four directions; what nothing took. */
function misses(
  id: string,
  players: PlayerCount = 4,
  prepare: (s: MatchState) => void = () => undefined,
): Miss[] {
  const s = newMatch({ level: getLevel(id), slots: ALL_SLOTS.slice(0, players) });
  for (const p of s.players) if (p.slot !== 0) p.connected = false;
  prepare(s);
  const { level } = s;
  const part = parts(level);
  const at = (p: { x: number; y: number }) =>
    part[Math.floor(p.y) * level.width + Math.floor(p.x)] ?? 0;
  const out: Miss[] = [];
  for (let y = 0; y < level.height; y++) {
    for (let x = 0; x < level.width; x++) {
      if (!isDry(level, x, y)) continue;
      for (const facing of FACINGS) {
        placeChef(s, 0, x + 0.5, y + 0.5, facing);
        const item = give(s, 0, RICE);
        resolveThrow(s, 0, []);
        let last = { x: x + 0.5, y: y + 0.5 };
        let side = at(last);
        const own = side;
        let floor = { x, y };
        while (s.items.has(item.id) && item.loc.kind === "flying") {
          const { x: fx, y: fy, dirX, dirY } = item.loc;
          last = { x: fx + (dirX * 8) / 60, y: fy + (dirY * 8) / 60 };
          stepFlights(s, []);
          side = at(last) || side;
          if (at(last) > 0) floor = { x: Math.floor(last.x), y: Math.floor(last.y) };
        }
        const { loc } = item;
        if (!s.items.has(item.id)) throw new Error("rice was lost");
        destroyItem(s, item.id);
        if (loc.kind === "inContainer") continue; // a pot took it
        if (loc.kind !== "onStation") throw new Error(`rice is ${loc.kind}`);
        const c = level.stations[loc.stationId - 1]!;
        if (c.x === Math.floor(last.x) && c.y === Math.floor(last.y)) continue; // it was taken
        const sides = SIDES.map(([dx, dy]) => at({ x: c.x + dx, y: c.y + dy })).filter(
          (n) => n > 0,
        );
        const hop = Math.hypot(c.x + 0.5 - last.x, c.y + 0.5 - last.y);
        out.push({
          from: `(${x},${y}) ${facing}`,
          own,
          side,
          sides,
          hop,
          counter: { x: c.x, y: c.y },
          floor,
        });
      }
    }
  }
  return out;
}

/** The parts of the stage with a counter a miss may go to. */
function furnished(id: string, players: PlayerCount): Set<number> {
  const level = loadLevel(getLevel(id), players);
  const part = parts(level);
  const homes = level.initialEquipment.map((e) => e.stationId);
  const counters = level.stations.filter((c) => c.type === "counter" && !homes.includes(c.id));
  return new Set(
    counters.flatMap((c) =>
      SIDES.map(([dx, dy]) => part[(c.y + dy) * level.width + c.x + dx] ?? 0),
    ),
  );
}

describe("a throw nothing takes", () => {
  it.each(STAGES.flatMap((id) => PLAYER_COUNTS.map((n) => [id, n] as const)))(
    "%s, %i players: goes to a counter on the side where it ended, if there is one",
    (id, n) => {
      const all = misses(id, n);
      const has = furnished(id, n);
      expect(all.length).toBeGreaterThan(20);
      const strays = all.filter((m) => m.side > 0 && has.has(m.side) && !m.sides.includes(m.side));
      expect(strays).toEqual([]);
    },
  );

  // At 3 and 4 players boards and stoves take the only counters of two baskets.
  it("every side has such a counter, but for these", () => {
    const bare = STAGES.flatMap((id) =>
      PLAYER_COUNTS.flatMap((n) => {
        const all = new Set(parts(loadLevel(getLevel(id), n)).filter((p) => p > 0));
        const without = [...all].filter((p) => !furnished(id, n).has(p));
        return without.length === 0 ? [] : [`${id} ${n}: ${without.length}`];
      }),
    );
    expect(bare).toEqual([
      "paper-windmill 3: 1",
      "paper-windmill 4: 2",
      "above-the-clouds 3: 1",
      "above-the-clouds 4: 1",
    ]);
  });

  // The two piers of this stage are joined at the top: one side, but the way round is long.
  it("wide-water: a miss that last passed over one pier stays on that pier", () => {
    const all = misses("wide-water").filter((m) => m.floor.y >= 4);
    for (const from of ["(2,8) 0", "(2,6) 0", "(3,6) 0", "(2,7) 0", "(3,7) 0"]) {
      expect(
        all.some((m) => m.from === from && m.floor.x <= 4),
        from,
      ).toBe(true);
    }
    expect(all.filter((m) => m.floor.x <= 4 !== m.counter.x <= 4)).toEqual([]);
  });

  it("wide-water: only from the last tile before the water does a throw get across", () => {
    const across = misses("wide-water").filter(
      (m) =>
        m.floor.y >= 4 && m.from.endsWith(" 0") && m.floor.x > 4 && !/^\((9|1\d),/.test(m.from),
    );
    expect(across.map((m) => m.from)).toEqual(["(4,5) 0", "(4,7) 0"]);
  });

  it.each(["three-baskets", "paper-windmill"])(
    "%s, 2 players: over the own basket it stays in the own basket",
    (id) => {
      const own = misses(id, 2).filter((m) => m.side === m.own);
      expect(own.length).toBeGreaterThan(50);
      expect(own.filter((m) => !m.sides.includes(m.own))).toEqual([]);
    },
  );

  it("zebra-crossing: over the road it goes back to the pavement it left, past the road it stays there", () => {
    const all = misses("zebra-crossing");
    const { level } = newMatch({ level: getLevel("zebra-crossing") });
    const part = parts(level);
    const upper = part[2 * level.width + 1]!;
    const lower = part[6 * level.width + 1]!;
    expect(upper).not.toBe(lower);
    for (const m of all) if (m.side > 0) expect(m.sides, m.from).toContain(m.side);
    const over = all.filter((m) => m.own === upper && m.side === lower);
    const back = all.filter((m) => m.own === upper && m.side === upper);
    expect(over.length).toBeGreaterThan(0);
    expect(back.length).toBeGreaterThan(0);
  });

  it("only with no free counter left on its side does it leave it", () => {
    let left = 0;
    const fill = (s: MatchState) => {
      const part = parts(s.level);
      left = part[2 * s.level.width + 2] ?? 0;
      for (const c of s.level.stations) {
        const beside = SIDES.some(
          ([dx, dy]) => part[(c.y + dy) * s.level.width + c.x + dx] === left,
        );
        if (c.type === "counter" && c.itemId === null && beside) putOn(s, c.id, RICE);
      }
    };
    const all = misses("three-baskets", 4, fill).filter((m) => m.side === left);
    expect(all.length).toBeGreaterThan(10);
    expect(all.every((m) => m.sides.length > 0 && !m.sides.includes(left))).toBe(true);
  });
});
