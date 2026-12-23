import { PLAYER_COUNTS, type PlayerCount } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { listLevels, UPCOMING_LEVELS } from "../index";
import { flood, parseGrid, type Pos, type StationInfo } from "../test-support/grid";

const key = (p: Pos): string => `${p.x},${p.y}`;
const show = (p: Pos): string => `(${p.x},${p.y})`;
const neighbours = (p: Pos): Pos[] => [
  { x: p.x + 1, y: p.y },
  { x: p.x - 1, y: p.y },
  { x: p.x, y: p.y + 1 },
  { x: p.x, y: p.y - 1 },
];

// test-kitchen is exempt: the end-to-end tests walk from its spawns and its layout is deliberately tiny.
const LEVELS = [...listLevels(), ...UPCOMING_LEVELS].filter((l) => !l.testOnly);

/** Every station except a plain counter (the extinguisher home is a counter, but it counts). */
const essential = (s: StationInfo): boolean => s.type !== "counter" || s.extinguisher;

const accessTiles = (s: StationInfo, walk: Set<string>): Pos[] =>
  neighbours(s).filter((p) => walk.has(key(p)));

/** Problems for one level at one player count. The gangplank counts as walkable. */
function problems(level: (typeof LEVELS)[number], n: PlayerCount): string[] {
  const g = parseGrid(level, n);
  const spawns = g.spawns.slice(0, n).filter((s): s is Pos => s !== null);
  const walk = flood(g, spawns, true);
  const out: string[] = [];
  const where = `${level.id} with ${n} players`;
  for (const st of g.stations.filter(essential)) {
    const label = `${st.symbol}${show(st)}`;
    const access = accessTiles(st, walk);
    const nonSpawn = access.filter((p) => !spawns.some((s) => key(s) === key(p)));
    if (nonSpawn.length === 0) out.push(`${where}: ${label} is usable only from a spawn tile`);
    spawns.forEach((s, i) => {
      const others = new Set(spawns.filter((_, j) => j !== i).map(key));
      const reach = flood(g, [s], true);
      // The other spawns are occupied: they are neither entered nor crossed.
      const blocked = new Set([...reach].filter((k) => !others.has(k)));
      const reachable = new Set<string>();
      const stack: Pos[] = [s];
      for (let p = stack.pop(); p !== undefined; p = stack.pop()) {
        if (reachable.has(key(p)) || !blocked.has(key(p))) continue;
        reachable.add(key(p));
        stack.push(...neighbours(p));
      }
      if (accessTiles(st, reachable).length === 0) {
        out.push(`${where}: ${label} is sealed from spawn ${i + 1} with the other spawns occupied`);
      }
    });
  }
  return out;
}

describe("spawn tiles do not seal stations", () => {
  for (const level of LEVELS) {
    for (const n of PLAYER_COUNTS) {
      it(`${level.id} with ${n} players: the test checks at least one essential station`, () => {
        expect(parseGrid(level, n).stations.filter(essential).length).toBeGreaterThan(0);
      });

      it(`${level.id} with ${n} players: every essential station stays reachable from each spawn, and no spawn is its only access`, () => {
        expect(problems(level, n)).toEqual([]);
      });
    }
  }
});
