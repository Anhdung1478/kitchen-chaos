import { describe, expect, it } from "vitest";
import {
  MAP_SYMBOLS,
  TUNING,
  findTransition,
  getContainer,
  getCookware,
  getIngredient,
  getLevel,
  getRecipe,
  listLevels,
} from "./index";
import type {
  CookMethod,
  CookwareId,
  IngredientDef,
  LevelDef,
  RecipeComponent,
  RecipeDef,
  StationType,
} from "./index";
import {
  applyOverrides,
  flood,
  isWalkable,
  parseGrid,
  walkableTiles,
  type ParsedGrid,
  type Pos,
  type StationInfo,
} from "./test-support/grid";

type Count = 2 | 3 | 4;
type Step = "chop" | CookMethod;

const COUNTS: readonly Count[] = [2, 3, 4];
const ALL = listLevels({ includeTest: true });
const REAL = ALL.filter((l) => !l.testOnly);
const COOKWARE_IDS: readonly CookwareId[] = ["pot", "pan", "steamer"];

const key = (p: Pos): string => `${p.x},${p.y}`;
const show = (p: Pos): string => `(${p.x},${p.y})`;
const neighbours = (p: Pos): Pos[] => [
  { x: p.x + 1, y: p.y },
  { x: p.x - 1, y: p.y },
  { x: p.x, y: p.y + 1 },
  { x: p.x, y: p.y - 1 },
];
const spawnsOf = (g: ParsedGrid, n: number = 4): Pos[] =>
  g.spawns.slice(0, n).filter((s): s is Pos => s !== null);
const profileOf = (level: LevelDef, n: Count) => level.profiles[`${n}`];
const usesContainer = (level: LevelDef, kind: "plate" | "bowl"): boolean =>
  level.menu.some((id) => getRecipe(id).container === kind);
// The package compiles with lib ES2023 and no DOM or Node types, which leave out this global.
declare function structuredClone<T>(value: T): T;
/** A copy of a frozen level that the test may edit. */
const editable = (level: LevelDef): LevelDef => structuredClone(level);
const setTile = (level: LevelDef, x: number, y: number, ch: string): void => {
  const row = level.grid[y] ?? "";
  level.grid[y] = row.slice(0, x) + ch + row.slice(x + 1);
};

// ---- the step model (same rules as recipeReachability.test.ts; copied, not imported) -------------

/** Alternative step lists that take the ingredient from raw to (state, method). */
function pathsTo(
  ing: IngredientDef,
  state: RecipeComponent["state"],
  method: CookMethod | null,
): Step[][] {
  const canChop = findTransition(ing, "raw", "chop") !== undefined;
  if (state === "raw") return [[]];
  if (state === "chopped") return canChop ? [["chop"]] : [];
  if (method === null) return [];
  const out: Step[][] = [];
  if (findTransition(ing, "raw", method) !== undefined) out.push([method]);
  if (canChop && findTransition(ing, "chopped", method) !== undefined) out.push(["chop", method]);
  return out;
}

const pathsOf = (c: RecipeComponent): Step[][] =>
  pathsTo(getIngredient(c.ingredient), c.state, c.method ?? null);

const cookwareFor = (m: CookMethod): CookwareId | undefined =>
  COOKWARE_IDS.find((id) => getCookware(id).method === m);

/** Does this station perform the step? chop: board; grill: grill; boil/fry/steam: stove with that cookware. */
function doesStep(s: StationInfo, step: Step): boolean {
  if (step === "chop") return s.type === "board";
  if (step === "grill") return s.type === "grill";
  return s.type === "stove" && s.cookware === cookwareFor(step);
}

const describeComponent = (r: RecipeDef, c: RecipeComponent, i: number): string =>
  `${r.id} component ${i + 1} (${c.ingredient} ${c.state}${c.method ? ` by ${c.method}` : ""})`;

// ---- station reachability -----------------------------------------------------------------------

/** Stations with one of their four neighbours in `tiles` (targetRange 1.1 reaches only those). */
function stationsTouching(g: ParsedGrid, tiles: ReadonlySet<string>): StationInfo[] {
  return g.stations.filter((s) => neighbours(s).some((p) => tiles.has(key(p))));
}

/**
 * Stations not next to any walkable tile reachable from the spawns of the players present at
 * count n, with every "=" treated as water.
 */
function unreachableStations(g: ParsedGrid, n: Count): StationInfo[] {
  const ok = new Set(stationsTouching(g, flood(g, spawnsOf(g, n), false)).map((s) => s.id));
  return g.stations.filter((s) => !ok.has(s.id));
}

/** A counter that starts empty: no extinguisher ("X"), no cookware, nothing placed on it. */
const isPlainCounter = (s: StationInfo): boolean =>
  s.type === "counter" && s.symbol === "C" && !s.extinguisher && s.cookware === null;

// ---- the check functions ------------------------------------------------------------------------

/**
 * contracts.md §2.6 completability at one player count, with that count's overrides applied. Only
 * stations next to a tile reachable from a spawn (gangplank retracted) count. Returns problem strings.
 */
function checkCompletable(level: LevelDef, n: Count): string[] {
  const g = parseGrid(level, n);
  const usable = stationsTouching(g, flood(g, spawnsOf(g), false));
  const where = `${level.id} with ${n} players`;
  const problems: string[] = [];
  for (const id of level.menu) {
    const r = getRecipe(id);
    const stack = getContainer(r.container).stack;
    const types = new Set<StationType>([...r.stations, stack, "serving-window"]);
    for (const type of types) {
      if (!usable.some((s) => s.type === type))
        problems.push(`${where}: ${r.id} needs a reachable ${type}`);
    }
    for (const cw of r.cookware) {
      if (!usable.some((s) => s.type === "stove" && s.cookware === cw)) {
        problems.push(`${where}: ${r.id} needs a reachable stove with a ${cw}`);
      }
    }
    r.components.forEach((c, i) => {
      const label = `${where}: ${describeComponent(r, c, i)}`;
      if (!usable.some((s) => s.crateIngredient === c.ingredient)) {
        problems.push(`${label} has no reachable crate of ${c.ingredient}`);
      }
      const paths = pathsOf(c);
      if (!paths.some((p) => p.every((step) => usable.some((s) => doesStep(s, step))))) {
        problems.push(
          `${label} has no path whose every step has a station (paths ${JSON.stringify(paths)})`,
        );
      }
    });
    for (const cw of COOKWARE_IDS) {
      const { method, capacity } = getCookware(cw);
      const need = r.components.filter((c) => c.state === "cooked" && c.method === method).length;
      const stoves = usable.filter((s) => s.type === "stove" && s.cookware === cw).length;
      if (need > capacity * stoves) {
        problems.push(
          `${where}: ${r.id} cooks ${need} by ${method} but ${stoves} ${cw}(s) hold ${capacity * stoves}`,
        );
      }
    }
  }
  return problems;
}

/** The grid has an "=" iff the level has the gangplank mechanic; at most one entry per mechanic. */
function checkGangplank(level: LevelDef): string[] {
  const problems: string[] = [];
  const plank = level.grid.some((row) => row.includes("="));
  const mechanic = level.environment.some((e) => e.id === "gangplank");
  if (plank && !mechanic) problems.push(`${level.id}: has an "=" tile but no gangplank mechanic`);
  if (mechanic && !plank) problems.push(`${level.id}: has the gangplank mechanic but no "=" tile`);
  const ids = level.environment.map((e) => e.id);
  if (new Set(ids).size !== ids.length)
    problems.push(`${level.id}: repeats an environment mechanic`);
  return problems;
}

/**
 * For a level with the gangplank: at every player count, spawn 1 cannot reach spawn 2 with the
 * gangplank retracted and can with it extended. A level without the mechanic has nothing to check.
 */
function checkDecks(level: LevelDef): string[] {
  if (!level.environment.some((e) => e.id === "gangplank")) return [];
  const problems: string[] = [];
  for (const n of COUNTS) {
    const g = parseGrid(level, n);
    const [a, b] = g.spawns;
    if (!a || !b) {
      problems.push(`${level.id} with ${n} players: spawns 1 and 2 are missing`);
      continue;
    }
    if (flood(g, [a], false).has(key(b))) {
      problems.push(
        `${level.id} with ${n} players: spawn 1 reaches spawn 2 with the gangplank retracted`,
      );
    }
    if (!flood(g, [a], true).has(key(b))) {
      problems.push(
        `${level.id} with ${n} players: spawn 1 cannot reach spawn 2 even with the gangplank extended`,
      );
    }
  }
  return problems;
}

/*
 * Deck model for checkDeckCompletable. The exact rule, with the gangplank RETRACTED (the worst case):
 * - A deck is a connected component of walkable tiles with every "=" treated as water.
 * - The chefs present at player count n stand on spawns 1..n (player order). A deck is manned when a
 *   present chef stands on it; chefs never change deck. A station is usable from a manned deck when
 *   one of its four neighbours is a tile of that deck (targetRange 1.1 reaches those, not diagonals).
 * - Hand-off links between two manned decks (symmetric):
 *   - counter link: a station of type "counter" with a tile of each deck among its four neighbours.
 *     Any item crosses it: an ingredient, cookware, a container or a dirty stack.
 *   - throw link: a tile of one deck and a tile of the other on the same row or column, at most
 *     TUNING.throwRange apart, with only water or gangplank tiles strictly between them (a station,
 *     wall or floor tile would stop the flight); the chef on the far tile catches. Only a single
 *     loose ingredient can be thrown (game-design §5), so this link carries ingredients only.
 *   "Ingredient groups" are the connected groups of manned decks under both links, "carry groups"
 *   under counter links only.
 * - A menu recipe is completable when some carry group H has a usable stack of the recipe's container
 *   and a usable serving window, some carry group has a usable dirty return and sink (the dish cycle),
 *   and every component has an alternative of pathsTo(...) whose crate and step stations (board for
 *   chop, grill, a stove with the method's cookware) are all usable from the ingredient group G that
 *   contains H (the loose ingredient is carried or thrown between them), and whose result reaches H:
 *   when the last step is a cookware method (boil, fry, steam), a stove with that cookware usable from
 *   a deck of H (cookware only crosses counters); otherwise (raw, chopped, grilled) the result is a
 *   loose ingredient, which reaches H because H lies inside G.
 */
interface DeckModel {
  deckOf: Map<string, number>;
  manned: Set<number>;
  ingredientGroup: Map<number, number>;
  carryGroup: Map<number, number>;
  counterLinks: [number, number][];
  throwLinks: [number, number][];
  /** Manned decks from which the station is usable. */
  usableFrom(s: StationInfo): number[];
}

function groups(nodes: Iterable<number>, links: readonly [number, number][]): Map<number, number> {
  const group = new Map<number, number>();
  for (const start of nodes) {
    if (group.has(start)) continue;
    const todo = [start];
    group.set(start, start);
    for (let d = todo.pop(); d !== undefined; d = todo.pop()) {
      for (const [a, b] of links) {
        const other = a === d ? b : b === d ? a : null;
        if (other !== null && !group.has(other)) {
          group.set(other, start);
          todo.push(other);
        }
      }
    }
  }
  return group;
}

function deckModel(g: ParsedGrid, n: Count): DeckModel {
  const deckOf = new Map<string, number>();
  let next = 0;
  for (const tile of walkableTiles(g, false)) {
    if (deckOf.has(key(tile))) continue;
    for (const t of flood(g, [tile], false)) deckOf.set(t, next);
    next += 1;
  }
  const manned = new Set(spawnsOf(g, n).map((s) => deckOf.get(key(s)) ?? -1));
  const deckAt = (p: Pos): number | undefined => {
    const d = deckOf.get(key(p));
    return d !== undefined && manned.has(d) ? d : undefined;
  };
  const usableFrom = (s: StationInfo): number[] => [
    ...new Set(neighbours(s).flatMap((p) => deckAt(p) ?? [])),
  ];
  const counterLinks: [number, number][] = [];
  for (const s of g.stations) {
    if (s.type !== "counter") continue;
    const ds = usableFrom(s);
    ds.forEach((a, i) => ds.slice(i + 1).forEach((b) => counterLinks.push([a, b])));
  }
  const throwLinks: [number, number][] = [];
  for (const from of walkableTiles(g, false)) {
    const a = deckAt(from);
    if (a === undefined) continue;
    for (const dir of [
      { x: 1, y: 0 },
      { x: 0, y: 1 },
    ]) {
      for (let k = 1; k <= TUNING.throwRange; k++) {
        const p = { x: from.x + dir.x * k, y: from.y + dir.y * k };
        const ch = g.at(p.x, p.y);
        if (isWalkable(ch, false)) {
          const b = deckAt(p);
          if (k >= 2 && b !== undefined && b !== a) throwLinks.push([a, b]);
          break;
        }
        if (ch !== "~" && ch !== "=") break;
      }
    }
  }
  return {
    deckOf,
    manned,
    ingredientGroup: groups(manned, [...counterLinks, ...throwLinks]),
    carryGroup: groups(manned, counterLinks),
    counterLinks,
    throwLinks,
    usableFrom,
  };
}

function checkDeckCompletable(level: LevelDef, n: Count): string[] {
  const g = parseGrid(level, n);
  const m = deckModel(g, n);
  const where = `${level.id} with ${n} players (gangplank retracted)`;
  const decksFor = (pred: (s: StationInfo) => boolean): Set<number> =>
    new Set(g.stations.filter(pred).flatMap((s) => m.usableFrom(s)));
  const carryGroupsOf = (decks: Set<number>): Set<number> =>
    new Set([...decks].map((d) => m.carryGroup.get(d) ?? -1));
  const problems: string[] = [];

  const dirty = carryGroupsOf(decksFor((s) => s.type === "dirty-return"));
  const sinks = carryGroupsOf(decksFor((s) => s.type === "sink"));
  if (![...dirty].some((h) => sinks.has(h))) {
    problems.push(
      `${where}: no manned decks can carry the dirty stack from a dirty return to a sink`,
    );
  }

  for (const id of level.menu) {
    const r = getRecipe(id);
    const stack = getContainer(r.container).stack;
    const stacks = carryGroupsOf(decksFor((s) => s.type === stack));
    const windows = carryGroupsOf(decksFor((s) => s.type === "serving-window"));
    const hubs = [...stacks].filter((h) => windows.has(h));
    if (hubs.length === 0) {
      problems.push(
        `${where}: ${r.id} has no manned decks that can take a ${r.container} and carry it to a serving window`,
      );
      continue;
    }
    /**
     * Why the component cannot be made and brought to carry group h: [] when it can. Otherwise, per
     * alternative path, the steps no deck of h's ingredient group can do, or the cookware hand-off.
     */
    const gaps = (c: RecipeComponent, h: number): string[] => {
      const hDecks = [...m.manned].filter((d) => m.carryGroup.get(d) === h);
      const gid = m.ingredientGroup.get(hDecks[0] ?? -1);
      const inG = (decks: Set<number>): boolean =>
        [...decks].some((d) => m.ingredientGroup.get(d) === gid);
      const out: string[] = [];
      for (const p of pathsOf(c)) {
        const missing = [
          ...(inG(decksFor((s) => s.crateIngredient === c.ingredient))
            ? []
            : [`crate of ${c.ingredient}`]),
          ...p.filter((step) => !inG(decksFor((s) => doesStep(s, step)))),
        ];
        const last = p[p.length - 1];
        if (missing.length > 0) {
          out.push(
            `no chef who can hand it on to the ${r.container} can reach a station for ${missing.join(", ")}`,
          );
        } else if (
          last !== undefined &&
          last !== "chop" &&
          last !== "grill" &&
          ![...decksFor((s) => doesStep(s, last))].some((d) => m.carryGroup.get(d) === h)
        ) {
          out.push(
            `no hand-off chain carries the ${cookwareFor(last)} from its stove to the ${r.container}`,
          );
        } else {
          return [];
        }
      }
      return out;
    };
    if (hubs.some((h) => r.components.every((c) => gaps(c, h).length === 0))) continue;
    const before = problems.length;
    r.components.forEach((c, i) => {
      const why = hubs.map((h) => gaps(c, h));
      if (why.some((list) => list.length === 0)) return;
      problems.push(
        `${where}: ${describeComponent(r, c, i)}: ${[...new Set(why.flat())].join("; ")}`,
      );
    });
    if (problems.length === before) {
      problems.push(`${where}: ${r.id} cannot gather all its components on one ${r.container}`);
    }
  }
  return problems;
}

// ---- the tests ----------------------------------------------------------------------------------

describe("grid shape", () => {
  for (const level of ALL) {
    it(`${level.id}: parses at every player count and has a wall or water border`, () => {
      for (const n of COUNTS) {
        const g = parseGrid(level, n);
        const border: string[] = [];
        for (let x = 0; x < g.width; x++) border.push(g.at(x, 0), g.at(x, g.height - 1));
        for (let y = 0; y < g.height; y++) border.push(g.at(0, y), g.at(g.width - 1, y));
        expect(
          border.filter((ch) => ch !== "#" && ch !== "~"),
          `${level.id} ${n}`,
        ).toEqual([]);
        expect(level.grid.every((row) => row.length === g.width)).toBe(true);
      }
    });

    it(`${level.id}: uses every crate letter and only existing ingredients`, () => {
      for (const [letter, ingredient] of Object.entries(level.crates)) {
        expect(
          level.grid.some((row) => row.includes(letter)),
          letter,
        ).toBe(true);
        expect(() => getIngredient(ingredient), letter).not.toThrow();
      }
    });
  }
});

describe("spawns", () => {
  for (const level of ALL) {
    it(`${level.id}: has the four spawns, each on a walkable tile, never overridden`, () => {
      const base = parseGrid(level, null);
      const targets = new Set(COUNTS.flatMap((n) => profileOf(level, n).extraStations.map(key)));
      for (const n of COUNTS) {
        const g = parseGrid(level, n);
        expect(
          g.spawns.every((s) => s !== null),
          `${n}`,
        ).toBe(true);
        expect(g.spawns).toEqual(base.spawns);
        g.spawns.forEach((s, i) => {
          if (!s) return;
          expect(g.at(s.x, s.y)).toBe(String(i + 1));
          expect(isWalkable(g.at(s.x, s.y), false), `spawn ${i + 1}`).toBe(true);
          expect(targets.has(key(s)), `spawn ${i + 1} is an override target`).toBe(false);
          expect(applyOverrides(level, n)[s.y]?.charAt(s.x)).toBe(String(i + 1));
        });
      }
    });
  }
});

describe("reachability", () => {
  for (const level of ALL) {
    it(`${level.id}: every walkable tile is reachable from a spawn with "=" treated as water`, () => {
      for (const n of COUNTS) {
        const g = parseGrid(level, n);
        const reach = flood(g, spawnsOf(g), false);
        const lost = walkableTiles(g, false).filter((p) => !reach.has(key(p)));
        expect(
          lost.length,
          `${level.id} ${n}: unreachable ${lost.slice(0, 5).map(show).join(" ")}`,
        ).toBe(0);
      }
    });

    /*
     * Station reachability (orchestrator ruling, Task 10). At every player count, with overrides
     * applied and the gangplank retracted, reachable means next to a walkable tile reachable from a
     * spawn of a present player:
     * - every station that is not a plain counter (crates, boards, stoves, grills, sinks, serving
     *   windows, dirty returns, trash, plate and bowl stacks, extinguisher holders) is reachable;
     * - a plain counter may be unreachable (a corner of an L-shaped worktop is decoration) only if
     *   it holds nothing at match start and is not the target of a tile override at any count.
     */
    it(`${level.id}: every station that is not a plain counter is reachable by a present player`, () => {
      for (const n of COUNTS) {
        const bad = unreachableStations(parseGrid(level, n), n).filter((s) => !isPlainCounter(s));
        expect(
          bad.map((s) => `${s.symbol}${show(s)}`),
          `${level.id} ${n}`,
        ).toEqual([]);
      }
    });

    it(`${level.id}: an unreachable plain counter starts empty and is never an override target`, () => {
      const targets = new Set(COUNTS.flatMap((n) => profileOf(level, n).extraStations.map(key)));
      for (const n of COUNTS) {
        const counters = unreachableStations(parseGrid(level, n), n).filter(isPlainCounter);
        for (const s of counters) {
          const where = `${level.id} ${n} ${show(s)}`;
          expect(level.grid[s.y]?.charAt(s.x), where).toBe("C");
          expect(s.extinguisher || s.cookware !== null || s.crateIngredient !== null, where).toBe(
            false,
          );
          expect(targets.has(key(s)), `${where} is an override target`).toBe(false);
        }
        // Informational bound: a grid edit that walls off a whole worktop should be noticed.
        expect(counters.length, `${level.id} ${n}`).toBeLessThanOrEqual(4);
      }
    });
  }
});

describe("gangplank mechanic", () => {
  for (const level of ALL) {
    it(`${level.id}: has an "=" iff it has the gangplank mechanic`, () => {
      expect(checkGangplank(level)).toEqual([]);
    });
  }

  it("fails a level that keeps the mechanic but loses its plank", () => {
    const copy = editable(getLevel("floating-restaurant"));
    setTile(copy, 8, 5, "~");
    expect(checkGangplank(copy)).toEqual([
      'floating-restaurant: has the gangplank mechanic but no "=" tile',
    ]);
  });

  it("fails a level that has a plank but no mechanic", () => {
    const copy = editable(getLevel("floating-restaurant"));
    copy.environment = [];
    expect(checkGangplank(copy)).toEqual([
      'floating-restaurant: has an "=" tile but no gangplank mechanic',
    ]);
  });
});

describe("Floating Restaurant decks", () => {
  const level = getLevel("floating-restaurant");

  it("splits the first two spawns onto different decks while the gangplank is retracted", () => {
    for (const n of COUNTS) {
      const g = parseGrid(level, n);
      const [s1, s2, s3, s4] = g.spawns;
      if (!s1 || !s2 || !s3 || !s4) throw new Error("missing spawn");
      expect(flood(g, [s1], false).has(key(s2)), `${n}`).toBe(false);
      expect(flood(g, [s1], false).has(key(s3)), `${n}`).toBe(true);
      expect(flood(g, [s2], false).has(key(s4)), `${n}`).toBe(true);
      expect(flood(g, [s1], true).has(key(s2)), `${n}`).toBe(true);
    }
    expect(checkDecks(level)).toEqual([]);
  });

  it("has the gangplank timings of game-design §9", () => {
    expect(level.environment).toEqual([
      { id: "gangplank", extendedSeconds: 10, retractedSeconds: 8, startsExtended: true },
    ]);
  });

  it("fails checkDecks when the plank is gone (the decks never connect)", () => {
    const copy = editable(level);
    setTile(copy, 8, 5, "~");
    const problems = checkDecks(copy);
    expect(problems).toHaveLength(3);
    for (const p of problems)
      expect(p).toContain("cannot reach spawn 2 even with the gangplank extended");
  });

  it("gives no other level an = tile or an environment mechanic", () => {
    for (const other of ALL.filter((l) => l.id !== level.id)) {
      expect(
        other.grid.some((row) => row.includes("=")),
        other.id,
      ).toBe(false);
      expect(other.environment, other.id).toEqual([]);
      expect(checkDecks(other), other.id).toEqual([]);
    }
  });
});

describe("required stations", () => {
  for (const level of ALL) {
    it(`${level.id}: has the service stations and exactly the stacks its menu needs`, () => {
      const plate = usesContainer(level, "plate");
      const bowl = usesContainer(level, "bowl");
      for (const n of COUNTS) {
        const types = new Set(parseGrid(level, n).stations.map((s) => s.type));
        for (const t of ["sink", "dirty-return", "serving-window", "trash"] as const) {
          expect(types.has(t), `${level.id} ${n} ${t}`).toBe(true);
        }
        expect(types.has("plate-stack"), `${level.id} ${n} plate-stack`).toBe(plate);
        expect(types.has("bowl-stack"), `${level.id} ${n} bowl-stack`).toBe(bowl);
        const p = profileOf(level, n);
        expect(p.plateCount > 0, `${level.id} ${n} plateCount`).toBe(plate);
        expect(p.bowlCount > 0, `${level.id} ${n} bowlCount`).toBe(bowl);
      }
    });
  }
});

describe("completability", () => {
  for (const level of ALL) {
    for (const n of COUNTS) {
      it(`${level.id} with ${n} players: every menu recipe has its crates, steps, stack and capacity`, () => {
        expect(checkCompletable(level, n)).toEqual([]);
      });

      it(`${level.id} with ${n} players: the chefs present can make every menu recipe with the gangplank retracted`, () => {
        expect(checkDeckCompletable(level, n)).toEqual([]);
      });
    }
  }

  it("fails when the Starter Kitchen loses its rice crate", () => {
    const copy = editable(getLevel("starter-kitchen"));
    expect(copy.grid[1]?.charAt(9)).toBe("r");
    setTile(copy, 9, 1, "C");
    const problems = checkCompletable(copy, 2);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("fried-rice");
    expect(problems[0]).toContain("rice");
    expect(problems[0]).toContain("crate");
  });

  it("fails capacity when the Starter Kitchen loses its pan", () => {
    const copy = editable(getLevel("starter-kitchen"));
    setTile(copy, 12, 4, "S");
    const problems = checkCompletable(copy, 2).join("\n");
    expect(problems).toContain("needs a reachable stove with a pan");
    expect(problems).toContain("cooks 1 by fry but 0 pan(s) hold 0");
  });

  describe("deck model on the Floating Restaurant", () => {
    const level = getLevel("floating-restaurant");

    it("links the two decks by the pass-through counters and by throws over the water", () => {
      const m = deckModel(parseGrid(level, 2), 2);
      expect(m.manned.size).toBe(2);
      expect(m.counterLinks).toHaveLength(3); // (8,2), (8,4), (8,7)
      expect(m.throwLinks).toHaveLength(3); // rows 3, 5 (retracted plank) and 6
    });

    it("still works when the counters are walled up, by throwing the ingredients across", () => {
      const copy = editable(level);
      for (const y of [2, 4, 7]) setTile(copy, 8, y, "#");
      for (const n of COUNTS) expect(checkDeckCompletable(copy, n), `${n}`).toEqual([]);
    });

    it("fails when the whole channel is walled up (no hand-off between decks)", () => {
      const copy = editable(level);
      for (let y = 1; y <= 8; y++) setTile(copy, 8, y, "#");
      for (const n of COUNTS) {
        const problems = checkDeckCompletable(copy, n).join("\n");
        expect(problems, `${n}`).toContain(
          `floating-restaurant with ${n} players (gangplank retracted): ramen component 1 (soup-bones cooked by boil): no chef who can hand it on to the bowl can reach a station for crate of soup-bones`,
        );
        // At 3+ players the override board at (11,4) stands on the right deck: only the crate is missing.
        const lettuce = n === 2 ? "crate of lettuce, chop\n" : "crate of lettuce\n";
        expect(`${problems}\n`, `${n}`).toContain(
          `spring-rolls component 3 (lettuce chopped): no chef who can hand it on to the plate can reach a station for ${lettuce}`,
        );
      }
    });

    it("fails at 2 players when both present chefs start on the left deck", () => {
      const copy = editable(level);
      setTile(copy, 10, 3, "3");
      setTile(copy, 6, 6, "2");
      const problems = checkDeckCompletable(copy, 2);
      expect(problems.join("\n")).toContain("dirty return to a sink");
      expect(problems.join("\n")).toContain("curry-rice has no manned decks that can take a plate");
      expect(checkDeckCompletable(copy, 3)).toEqual([]);
    });

    it("fails when nobody on the stove deck can be reached by a cookware hand-off", () => {
      // Wall up the channel but leave the water gaps: ingredients cross by throwing; then move the
      // pots to the left deck, so cooked food can only leave in a pot, which cannot be thrown.
      const copy = editable(level);
      for (const y of [2, 4, 7]) setTile(copy, 8, y, "#");
      for (const [x, y] of [
        [10, 1],
        [11, 1],
        [12, 1],
        [10, 8],
      ] as const)
        setTile(copy, x, y, "C");
      setTile(copy, 7, 1, "U");
      const problems = checkDeckCompletable(copy, 2).join("\n");
      expect(problems).toContain(
        "ramen component 1 (soup-bones cooked by boil): no hand-off chain carries the pot from its stove to the bowl",
      );
      expect(problems).not.toContain("spring-rolls component 2"); // the steamer stays on the right
    });
  });

  it("measures throws against TUNING.throwRange", () => {
    const base = editable(getLevel("test-kitchen"));
    const near = { ...base, grid: ["##########", "#1.~~~~.2#", "#3.~~~~.4#", "##########"] };
    const far = { ...base, grid: ["###########", "#1.~~~~~.2#", "#3.~~~~~.4#", "###########"] };
    expect(TUNING.throwRange).toBe(5);
    expect(deckModel(parseGrid(near, null), 2).throwLinks).toHaveLength(2);
    expect(deckModel(parseGrid(far, null), 2).throwLinks).toHaveLength(0);
  });
});

describe("profiles", () => {
  for (const level of ALL) {
    it(`${level.id}: has sound weights and star thresholds`, () => {
      expect(Object.keys(level.profiles).sort()).toEqual(["2", "3", "4"]);
      for (const n of COUNTS) {
        const p = profileOf(level, n);
        expect(Object.keys(p.recipeWeights).sort(), `${n}`).toEqual([...level.menu].sort());
        const weights = Object.values(p.recipeWeights);
        expect(
          weights.every((w) => w >= 0),
          `${n}`,
        ).toBe(true);
        if (!level.testOnly) {
          expect(
            weights.reduce((a, b) => a + b, 0),
            `${n}`,
          ).toBe(100);
          expect(weights.filter((w) => w > 0).length, `${n}`).toBeGreaterThanOrEqual(2);
        }
        const [a, b, c] = p.starThresholds;
        expect(a > 0 && a < b && b < c, `${n} ${String(p.starThresholds)}`).toBe(true);
      }
    });
  }

  for (const level of REAL) {
    it(`${level.id}: gets harder from 2 to 3 to 4 players`, () => {
      const [p2, p3, p4] = COUNTS.map((n) => profileOf(level, n));
      if (!p2 || !p3 || !p4) throw new Error("missing profile");
      const pairs = [
        [p2, p3],
        [p3, p4],
      ] as const;
      for (const [lo, hi] of pairs) {
        expect(hi.orderInterval).toBeLessThan(lo.orderInterval);
        expect(hi.maxActiveOrders).toBeGreaterThanOrEqual(lo.maxActiveOrders);
        expect(hi.deadlineMultiplier).toBeLessThanOrEqual(lo.deadlineMultiplier);
        expect(hi.plateCount).toBeGreaterThanOrEqual(lo.plateCount);
        expect(hi.bowlCount).toBeGreaterThanOrEqual(lo.bowlCount);
        hi.starThresholds.forEach((s, i) =>
          expect(s).toBeGreaterThan(lo.starThresholds[i] ?? Infinity),
        );
      }
      expect([p2, p3, p4].map((p) => p.extraStations.length)).toEqual([0, 1, 2]);
    });
  }

  it("gives test-only levels one profile for every count, with one order at a time", () => {
    for (const level of ALL.filter((l) => l.testOnly)) {
      expect(level.profiles["3"]).toEqual(level.profiles["2"]);
      expect(level.profiles["4"]).toEqual(level.profiles["2"]);
      expect(level.profiles["2"].maxActiveOrders).toBe(1);
    }
  });

  it("serves harder dishes on average with more players", () => {
    for (const id of ["night-market", "floating-restaurant"]) {
      const level = getLevel(id);
      const means = COUNTS.map((n) => {
        const entries = Object.entries(profileOf(level, n).recipeWeights);
        const total = entries.reduce((sum, [, w]) => sum + w, 0);
        return entries.reduce((sum, [r, w]) => sum + w * getRecipe(r).difficulty, 0) / total;
      });
      const [m2, m3, m4] = means;
      expect(m3, `${id} ${means.join(" ")}`).toBeGreaterThan(m2 ?? Infinity);
      expect(m4, `${id} ${means.join(" ")}`).toBeGreaterThan(m3 ?? Infinity);
    }
  });
});

describe("overrides", () => {
  for (const level of ALL) {
    it(`${level.id}: replace plain counters with stations, keep station ids stable`, () => {
      for (const n of COUNTS) {
        expect(() => applyOverrides(level, n)).not.toThrow();
        for (const o of profileOf(level, n).extraStations) {
          expect(level.grid[o.y]?.charAt(o.x), `${n} ${show(o)}`).toBe("C");
          const def = MAP_SYMBOLS[o.symbol];
          const crate = /^[a-z]$/.test(o.symbol) && Object.hasOwn(level.crates, o.symbol);
          expect(crate || def?.kind === "station", `${n} ${o.symbol}`).toBe(true);
        }
      }
      const three = profileOf(level, 3).extraStations;
      expect(profileOf(level, 4).extraStations.slice(0, three.length)).toEqual(three);
      const layout = (n: Count) => parseGrid(level, n).stations.map((s) => [s.id, s.x, s.y]);
      expect(layout(3)).toEqual(layout(2));
      expect(layout(4)).toEqual(layout(2));
    });
  }
});

describe("listLevels", () => {
  it("hides test-kitchen unless asked, and lists it last", () => {
    for (const list of [listLevels(), listLevels({ includeTest: false })]) {
      expect(list.map((l) => l.id)).not.toContain("test-kitchen");
    }
    const all = listLevels({ includeTest: true });
    expect(all[all.length - 1]?.id).toBe("test-kitchen");
    expect(getLevel("test-kitchen").id).toBe("test-kitchen");
    expect(all.filter((l) => l.testOnly).map((l) => l.id)).toEqual(["test-kitchen"]);
  });
});

describe("immutability", () => {
  it("freezes the levels and the tuning", () => {
    const level = getLevel("starter-kitchen");
    expect(Object.isFrozen(level)).toBe(true);
    expect(() => level.grid.push("x")).toThrow(TypeError);
    expect(Object.isFrozen(TUNING)).toBe(true);
  });
});
