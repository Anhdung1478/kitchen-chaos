// The fuzz of filled bread (contracts §5.4, row 10): bakers fill grilled bread on counters, crates and in their
// hands, bring it onto plates and serve it, among random chefs, throwers and fires, with the real content and a
// menu of every banh mi; in two runs a fire comes to it. Every invariant is checked after every tick, and that filled
// bread is only where it may be; the client's prompt is compared with the server's rule on the way.
import { listRecipes } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { promptFor, selectInteractRule } from "../interaction";
import { buildInteractView } from "../interaction/view";
import { buildSnapshot } from "../snapshot";
import { ALL_KITCHEN } from "../testing/allKitchen";
import { withMenu } from "../testing/fixtures";
import { igniteStation } from "../processing";
import { runFuzz, type FuzzResult, type Role } from "../testing/fuzz";
import type { MatchState, Slot } from "./types";

const MENU = listRecipes().filter((r) => r.components.some((c) => c.ingredient === "bread"));
const LEVEL = withMenu(
  { ...ALL_KITCHEN, durationSeconds: 600 },
  MENU.map((r) => r.id),
);
const TICKS = 12000;
/** The prompt is compared every this many ticks. */
const PROMPT_EVERY = 7;
/** Where bread with fillings may be. */
const PLACES = ["held", "counter", "crate"];
const ALL_SLOTS: readonly Slot[] = [0, 1, 2, 3];
interface Run {
  seed: number;
  roles: Role[];
  /** Counters with filled bread catch fire: bakers leave it there too seldom for a fire that spreads to find it. */
  fires?: boolean;
}
const RUNS: readonly Run[] = [
  { seed: 1, roles: ["baker"] },
  { seed: 2, roles: ["baker", "baker"] },
  { seed: 3, roles: ["baker", "baker", "washer", "firefighter"] },
  { seed: 4, roles: ["baker", "baker", "washer", "random"] },
  { seed: 5, roles: ["baker", "baker", "thrower", "lateFirefighter"] },
  { seed: 6, roles: ["baker", "baker", "thrower", "catcher"] },
  { seed: 7, roles: ["baker", "baker", "washer", "firefighter"], fires: true },
  { seed: 10, roles: ["baker", "baker", "washer", "firefighter"], fires: true },
];
/** At least this many ticks between two of these fires. */
const FIRE_EVERY = 1200;

interface Seen {
  /** Times a bread got a filling, by the place of the bread. */
  fills: Record<string, number>;
  /** Times bread with fillings went onto a plate, and burnt with them. */
  plated: number;
  burnt: number;
  /** Fillings in the fullest bread. */
  most: number;
  served: number;
}

/** Watches the bread of a match: counts what happens to it and reports it anywhere it may not be. */
function watchBread(seen: Seen): (s: MatchState) => string[] {
  let before = new Map<number, { n: number; burnt: boolean }>();
  return (s) => {
    const problems: string[] = [];
    const now = new Map<number, { n: number; burnt: boolean }>();
    for (const item of s.items.values()) {
      if (item.def !== "bread") continue;
      const { loc, state } = item;
      const n = item.contents.length;
      const was = before.get(item.id);
      now.set(item.id, { n, burnt: state === "burnt" });
      const place =
        loc.kind === "onStation" ? (s.level.stations[loc.stationId - 1]?.type ?? "?") : loc.kind;
      if (was !== undefined && n > was.n) seen.fills[place] = (seen.fills[place] ?? 0) + 1;
      if (was !== undefined && was.n > 0 && loc.kind === "inContainer") seen.plated += 1;
      if (n === 0) continue;
      if (was?.burnt === false && state === "burnt") seen.burnt += 1;
      seen.most = Math.max(seen.most, n);
      if (!PLACES.includes(place)) problems.push(`bread ${item.id} with fillings is at ${place}`);
    }
    before = now;
    return problems;
  };
}

/** The client's prompt, from the snapshot, is the server's rule: for every chef. */
function promptProblems(s: MatchState): string[] {
  const problems: string[] = [];
  for (const p of s.players) {
    if (!p.present || !p.connected) continue;
    const snap = buildSnapshot(s, p.slot, true);
    const prompt = promptFor({
      slot: p.slot,
      body: p.body,
      level: s.level,
      items: new Map((snap.items ?? []).map((i) => [i.id, i])),
      stations: new Map((snap.stations ?? []).map((st) => [st.id, st])),
      menu: s.menu,
      orders: snap.orders ?? [],
      justTook: buildInteractView(s, p.slot).justTook,
    });
    const client = JSON.stringify(prompt.interact);
    const server = JSON.stringify(selectInteractRule(buildInteractView(s, p.slot)));
    if (client !== server) problems.push(`slot ${p.slot}: prompt ${client}, rule ${server}`);
  }
  return problems;
}

/** Sets a counter alight that has bread with fillings on it, at most every FIRE_EVERY ticks. */
function fireStarter(): (s: MatchState) => void {
  let next = 0;
  return (s) => {
    if (s.tick < next) return;
    const at = s.level.stations.find(
      (st) =>
        st.type === "counter" &&
        st.fire === null &&
        st.itemId !== null &&
        [s.items.get(st.itemId)].some((i) => i?.def === "bread" && i.contents.length > 0),
    );
    if (at === undefined) return;
    igniteStation(s, at.id, s.pendingEvents);
    next = s.tick + FIRE_EVERY;
  };
}

function play(g: Run): { result: FuzzResult; seen: Seen } {
  const seen: Seen = { fills: {}, plated: 0, burnt: 0, most: 0, served: 0 };
  const watch = watchBread(seen);
  const result = runFuzz({
    level: LEVEL,
    slots: ALL_SLOTS.slice(0, g.roles.length),
    seed: g.seed,
    ticks: TICKS,
    roles: g.roles,
    ...(g.fires === true ? { before: fireStarter() } : {}),
    check: (s) => [...watch(s), ...(s.tick % PROMPT_EVERY === 0 ? promptProblems(s) : [])],
  });
  seen.served = result.eventCounts["orderServed"] ?? 0;
  return { result, seen };
}

const cache = new Map<number, ReturnType<typeof play>>();
function run(g: Run): ReturnType<typeof play> {
  const hit = cache.get(g.seed) ?? play(g);
  cache.set(g.seed, hit);
  return hit;
}

describe("runFuzz with bakers who fill bread (real content)", () => {
  it.each(RUNS)(
    `seed $seed, $roles, ${TICKS} ticks: no violation`,
    (g) => {
      const { result } = run(g);
      expect(result.violations, result.replay ?? "").toEqual([]);
      expect(result.refusedInputs).toBe(0);
    },
    30_000,
  ); // about 1 s each

  it("fills bread everywhere it may be, up to 3, burns it, plates it and serves it: summed over the runs", () => {
    const all = RUNS.map((g) => run(g).seen);
    const why = JSON.stringify(all);
    for (const place of PLACES) {
      const n = all.reduce((sum, x) => sum + (x.fills[place] ?? 0), 0);
      expect(n, `${place} in ${why}`).toBeGreaterThan(0);
    }
    expect(Math.max(...all.map((x) => x.most)), why).toBe(3);
    expect(
      all.reduce((n, x) => n + x.burnt, 0),
      why,
    ).toBeGreaterThan(0);
    expect(
      all.reduce((n, x) => n + x.plated, 0),
      why,
    ).toBeGreaterThan(0);
    expect(
      all.reduce((n, x) => n + x.served, 0),
      why,
    ).toBeGreaterThan(0);
  }, 60_000); // alone it plays every run

  it("is deterministic: a run twice gives equal digests and event logs", () => {
    const g = RUNS.at(-1);
    if (g === undefined) throw new Error("no run");
    const again = play(g).result;
    expect(again.digest).toBe(run(g).result.digest);
    expect(again.eventLog).toBe(run(g).result.eventLog);
  }, 30_000);
});
