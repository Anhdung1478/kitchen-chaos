import { CHAPTERS, getLevel, getRecipe } from "@kc/game-content";
import type { LevelDef } from "@kc/game-content";
import { PLAYER_COUNTS } from "@kc/shared";
import type { PlayerCount } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { tuning } from "../../src/content";
import { FIRST_STAR, estimateLevel } from "./model";
import type { LevelEstimate } from "./model";
import { playSteadyTeam, steadyMatches, worstSteadyMatch } from "./steadyTeam";
import type { SteadyTeam } from "./steadyTeam";

/**
 * In these chapters the work of an order grows so much from stage to stage that the deadlines are
 * compared by the second of work, not in seconds (milestone-12.md §B8).
 */
const BY_WORK: ReadonlySet<string> = new Set(["busy-street", "sky-balloons", "volcano-rim"]);
/** How much more deadline per second of work their last stage may give than the last one of Chapter 3. */
const MOST_END_SLACK = 1.2;

/** Seconds of deadline for each second of work: comparable between kitchens of different sizes. */
const slack = (e: LevelEstimate): number => e.deadlineSeconds / e.labourSeconds;

/**
 * Stages that give a lone chef a longer wait than the rest, and the longest multiplier each may have.
 * An order waits about as long as a lone chef needs for one dish or two, so on these the scripted chef
 * (src/testing/solo.ts) went home without a star too often. They were chosen on seeds 1 to 40. Measured
 * once on 80 other seeds, it still gets no star in 8 to 16 of 80 matches (docs/balance.md, "Longer waits
 * alone").
 */
const LONGER_ALONE: Readonly<Record<string, number>> = {
  "night-market": 1.83,
  "dinner-rush": 2.64,
  "floating-restaurant": 3.25,
  "rush-hour": 2.92,
  "above-the-clouds": 4.39,
  "lava-river": 3.23,
  "crater-kitchen": 6.8,
};
/**
 * Those of them that this takes out of the rules about the deadline, for a lone chef only: they give
 * more time than the stage before, or than the end of a chapter may. All the other rules hold for them.
 */
const OUT_OF_ORDER_ALONE = [
  "dinner-rush",
  "floating-restaurant",
  "above-the-clouds",
  "crater-kitchen",
];

function isExcepted(e: LevelEstimate): boolean {
  return e.players === 1 && OUT_OF_ORDER_ALONE.includes(e.levelId);
}

/**
 * The slow team (FIRST_STAR) serves a dish every 35 or 40 s, whatever its size. Where orders come fast
 * and wait only about a minute, too many run out at that pace, and the first star can't be lower than
 * two dishes. On these stages a team wins that is this many seconds a dish faster for every chef after
 * the first: 36, 32 and 28 s for 2, 3 and 4 chefs in Chapters 1 and 2.
 */
const FASTER_PER_CHEF = 4;
const TOO_SLOW_FOR_A_STAR = [
  "first-grill 4",
  "frying-corner 3",
  "frying-corner 4",
  "starter-kitchen 2",
  "starter-kitchen 3",
  "starter-kitchen 4",
  "pho-stall 3",
  "pho-stall 4",
  "steam-corner 2",
  "steam-corner 3",
  "steam-corner 4",
  "narrow-alley 3",
  "narrow-alley 4",
  "busy-stalls 3",
  "busy-stalls 4",
  "night-market 3",
  "night-market 4",
  "twin-decks 4",
  "crowded-pavement 4",
];

/**
 * A lone player of average speed: the share of 200 draws of orders, in percent, in which they get a star,
 * rounded down. It is no goal: orders are meant to wait this short. It is here so that no change makes a
 * stage harder alone without anyone noticing. When a change makes one easier, raise its number.
 */
const STAR_ALONE: Readonly<Record<string, number>> = {
  "first-grill": 95,
  "frying-corner": 95,
  "starter-kitchen": 80,
  "pho-stall": 95,
  "steam-corner": 95,
  "narrow-alley": 95,
  "busy-stalls": 95,
  "night-market": 95,
  "twin-decks": 95,
  "moving-plank": 95,
  "boiling-deck": 95,
  "slow-simmer": 95,
  "wide-water": 95,
  "dinner-rush": 90,
  "floating-restaurant": 95,
  "street-corner": 95,
  "crowded-pavement": 95,
  "zebra-crossing": 95,
  "two-way-street": 95,
  "rush-hour": 95,
  "first-flight": 95,
  "two-planks": 95,
  "three-baskets": 95,
  "paper-windmill": 95,
  "above-the-clouds": 30,
  "warm-ground": 95,
  "ash-rain": 95,
  "hot-stones": 95,
  "lava-river": 20,
  "crater-kitchen": 95,
};
/** Below this an average player alone is more likely to lose the stage than to win it. */
const EVEN_CHANCE = 50;

/** The share of the draws, in percent, in which the team scores at least so much. */
function chance(level: LevelDef, n: PlayerCount, team: SteadyTeam, score: number): number {
  const matches = steadyMatches(level, n, team);
  return (100 * matches.filter((m) => m.score >= score).length) / matches.length;
}

it("covers the six chapters", () => {
  expect(CHAPTERS.map((c) => c.id)).toEqual([
    "starter-kitchen",
    "night-market",
    "floating-restaurant",
    ...BY_WORK,
  ]);
});

describe.each(CHAPTERS.map((c) => [c.id, c] as const))("chapter %s", (id, chapter) => {
  const stages = chapter.stages.map((id) => getLevel(id));

  it.each(PLAYER_COUNTS)("%i players: every stage is harder than the one before", (players) => {
    const estimates = stages.map((s) => estimateLevel(s, players));
    for (const [i, e] of estimates.entries()) {
      const before = estimates[i - 1];
      if (before === undefined) continue;
      // More work in an order, more of the team's time asked for, less time for each order.
      expect(e.labourSeconds, e.levelId).toBeGreaterThan(before.labourSeconds);
      expect(e.load, e.levelId).toBeGreaterThan(before.load);
      if (isExcepted(e)) continue;
      if (BY_WORK.has(id)) expect(slack(e), e.levelId).toBeLessThan(slack(before));
      else expect(e.deadlineSeconds, e.levelId).toBeLessThan(before.deadlineSeconds);
    }
  });

  it.each([3, 4] as const)("%i players: orders come faster from stage to stage", (players) => {
    const profiles = stages.map((s) => s.profiles[players]);
    for (const [i, p] of profiles.entries()) {
      const before = profiles[i - 1];
      if (before === undefined) continue;
      expect(p.orderInterval).toBeLessThan(before.orderInterval);
      expect(p.maxActiveOrders).toBeGreaterThanOrEqual(before.maxActiveOrders);
    }
  });

  it.each(PLAYER_COUNTS)("%i players: in the last stage each chef mostly has an order", (n) => {
    const last = stages[stages.length - 1];
    if (last === undefined) throw new Error("no stages");
    expect(estimateLevel(last, n).ownOrder).toBeGreaterThan(0.8);
  });

  const cases = stages.flatMap((s) => PLAYER_COUNTS.map((n) => ({ id: s.id, n, level: s })));

  it.each(cases)("$id, $n players: has the stars of the model", ({ level, n }) => {
    const e = estimateLevel(level, n);
    expect(e.current).toEqual(e.suggested);
  });

  it.each(cases)("$id, $n players: one served dish is not enough for a star", ({ level, n }) => {
    const best = Math.max(...level.menu.map((id) => getRecipe(id).baseScore + tuning().tipHigh));
    expect(level.profiles[n].starThresholds[0]).toBeGreaterThan(best);
  });

  it.each(cases)("$id, $n players: a slow team still wins the stage", ({ level, n }) => {
    const { slowSecondsPerDish } = FIRST_STAR[level.theme];
    const [first] = level.profiles[n].starThresholds;
    const wins = (secondsPerDish: number) =>
      worstSteadyMatch(level, n, { secondsPerDish }).score >= first;
    const tooSlow = TOO_SLOW_FOR_A_STAR.includes(`${level.id} ${n}`);
    expect(wins(slowSecondsPerDish)).toBe(!tooSlow);
    if (tooSlow) expect(wins(slowSecondsPerDish - FASTER_PER_CHEF * (n - 1))).toBe(true);
  });

  it.each(cases)(
    "$id, $n players: an average team loses no more orders than it serves",
    ({ level, n }) => {
      const { secondsPerDish } = estimateLevel(level, n).averageTeam;
      const { served, expired } = worstSteadyMatch(level, n, { secondsPerDish });
      expect(expired).toBeLessThanOrEqual(served);
    },
  );

  it.each(cases)(
    "$id, $n players: an average team gets 2 stars and a fast team 3 in at least half of its matches",
    ({ level, n }) => {
      const { averageTeam, fastTeam } = estimateLevel(level, n);
      const [, second, third] = level.profiles[n].starThresholds;
      const twoStars = chance(level, n, averageTeam, second);
      // Where an average player alone mostly gets no star at all, 2 stars can't be their usual score.
      if (n === 1 && (STAR_ALONE[level.id] ?? 0) < EVEN_CHANCE) expect(twoStars).toBeLessThan(50);
      else expect(twoStars).toBeGreaterThanOrEqual(50);
      expect(chance(level, n, fastTeam, third)).toBeGreaterThanOrEqual(50);
    },
  );
});

describe.each(PLAYER_COUNTS)("the whole campaign, %i players", (players) => {
  const chapters = CHAPTERS.map((c) => {
    const stages = c.stages.map((id) => estimateLevel(getLevel(id), players));
    const start = stages[0];
    const end = stages[stages.length - 1];
    if (start === undefined || end === undefined) throw new Error("an empty chapter");
    return { id: c.id, start, end };
  });

  it("starts and ends each chapter harder than the chapter before, with a step back between", () => {
    const endOfOld = chapters.filter((c) => !BY_WORK.has(c.id)).at(-1)?.end;
    if (endOfOld === undefined) throw new Error("no old chapter");
    for (const [i, { id, start, end }] of chapters.entries()) {
      const before = chapters[i - 1];
      if (before === undefined) continue;
      expect(start.labourSeconds, start.levelId).toBeGreaterThan(before.start.labourSeconds);
      expect(start.load, start.levelId).toBeGreaterThan(before.start.load);
      expect(slack(start), start.levelId).toBeLessThan(slack(before.start));

      expect(end.load, end.levelId).toBeGreaterThan(before.end.load);
      if (isExcepted(end)) {
        // Its longest multiplier is tested below.
      } else if (BY_WORK.has(id)) {
        const mostSlack = MOST_END_SLACK * slack(endOfOld);
        expect(slack(end), end.levelId).toBeLessThanOrEqual(mostSlack);
      } else {
        expect(slack(end), end.levelId).toBeLessThan(slack(before.end));
      }

      expect(start.load, start.levelId).toBeLessThan(before.end.load);
      expect(slack(start), start.levelId).toBeGreaterThan(slack(before.end));
    }
  });
});

describe("the longer waits of a lone chef", () => {
  it.each(Object.entries(LONGER_ALONE))("%s: no longer than was measured", (id, most) => {
    expect(getLevel(id).profiles["1"].deadlineMultiplier).toBeLessThanOrEqual(most);
  });

  it.each(PLAYER_COUNTS)(
    "%i players: no other stage of chapters 4 to 6 breaks the two rules",
    (n) => {
      const endOfOld = CHAPTERS.filter((c) => !BY_WORK.has(c.id))
        .at(-1)
        ?.stages.at(-1);
      if (endOfOld === undefined) throw new Error("no old chapter");
      const most = MOST_END_SLACK * slack(estimateLevel(getLevel(endOfOld), n));
      const later = CHAPTERS.filter((c) => BY_WORK.has(c.id));
      const breaking = later.flatMap(({ stages }) => {
        const slacks = stages.map((id) => slack(estimateLevel(getLevel(id), n)));
        return stages.filter((_, i) => {
          const now = slacks[i] ?? Infinity;
          const notLess = i > 0 && now >= (slacks[i - 1] ?? 0);
          return notLess || (i === stages.length - 1 && now > most);
        });
      });
      const allowed = OUT_OF_ORDER_ALONE.filter((id) => later.some((c) => c.stages.includes(id)));
      expect(breaking).toEqual(n === 1 ? allowed : []);
    },
  );
});

describe("an average player alone", () => {
  /** The average pace, always the oldest order: a lone chef has no one to serve out of turn. */
  const chanceOfAStar = (id: string): number => {
    const level = getLevel(id);
    const secondsPerDish = estimateLevel(level, 1).soloOrderSeconds;
    return chance(level, 1, { secondsPerDish }, level.profiles["1"].starThresholds[0]);
  };

  it("has a chance of a star written down for every stage", () => {
    expect(Object.keys(STAR_ALONE)).toEqual(CHAPTERS.flatMap((c) => c.stages));
  });

  it.each(Object.entries(STAR_ALONE))(
    "%s: gets a star in at least %i%% of matches",
    (id, least) => {
      expect(chanceOfAStar(id)).toBeGreaterThanOrEqual(least);
    },
  );

  it("mostly loses 5-5 above-the-clouds and 6-4 lava-river, and no other stage", () => {
    const weak = Object.keys(STAR_ALONE).filter((id) => chanceOfAStar(id) < EVEN_CHANCE);
    expect(weak).toEqual(["above-the-clouds", "lava-river"]);
  });

  it("loses 1-3 starter-kitchen about once in five matches: the hardest stage before 5-5", () => {
    const before = Object.keys(STAR_ALONE).slice(
      0,
      Object.keys(STAR_ALONE).indexOf("above-the-clouds"),
    );
    const hardest = Math.min(...before.map(chanceOfAStar));
    expect(chanceOfAStar("starter-kitchen")).toBe(hardest);
    expect(hardest).toBeLessThan(90);
  });
});

describe("chapters 1 to 3", () => {
  /**
   * Work of an order for 1, 2, 3 and 4 players, as it was before the model learned chapters 4 to 6. The dish racks
   * changed it on two stages: busy-stalls has its third and fourth board elsewhere, floating-restaurant its sink.
   */
  const WORK: Record<string, [number, number, number, number]> = {
    "first-grill": [17.515, 18.033, 18.292, 18.551],
    "frying-corner": [19.794, 20.071, 20.257, 20.442],
    "starter-kitchen": [28.738, 29.219, 28.588, 27.814],
    "pho-stall": [18.225, 18.713, 18.985, 19.455],
    "steam-corner": [19.196, 20.029, 20.429, 20.376],
    "narrow-alley": [21.996, 22.518, 21.613, 21.659],
    "busy-stalls": [25.787, 26.582, 27.129, 27.465],
    "night-market": [27.724, 27.783, 27.477, 27.559],
    "twin-decks": [23.625, 24.044, 24.527, 24.846],
    "moving-plank": [27.254, 27.843, 28.431, 28.146],
    "boiling-deck": [30.274, 30.324, 30.411, 30.498],
    "slow-simmer": [36.212, 36.959, 35.882, 36.219],
    "wide-water": [37.207, 38.215, 39.749, 40.223],
    "dinner-rush": [38.519, 39.391, 40.401, 41.334],
    "floating-restaurant": [42.37, 42.581, 42.451, 42.591],
  };

  it("keep the work of an order they always had: the new costs do not touch them", () => {
    const old = CHAPTERS.filter((c) => !BY_WORK.has(c.id)).flatMap((c) => c.stages);
    expect(Object.keys(WORK)).toEqual(old);
    for (const [id, work] of Object.entries(WORK)) {
      const now = PLAYER_COUNTS.map((n) => estimateLevel(getLevel(id), n).labourSeconds);
      expect(
        now.map((x) => Number(x.toFixed(3))),
        id,
      ).toEqual(work);
    }
  });
});

describe("playSteadyTeam", () => {
  const level = getLevel("first-grill");

  it("serves one dish every so many seconds until the end", () => {
    // 180 s: dishes at 40, 80, 120 and 160 s.
    expect(playSteadyTeam(level, 1, { secondsPerDish: 40 }, 1)).toMatchObject({
      served: 4,
      expired: 0,
    });
    expect(playSteadyTeam(level, 1, { secondsPerDish: 200 }, 1)).toMatchObject({
      score: 0,
      served: 0,
    });
  });

  it("scores with the engine's tips and combo", () => {
    // One Bánh mì pork (12) after 50 of its 94 s: the middle tip (8), no combo yet.
    const minute = { ...level, durationSeconds: 60 };
    expect(playSteadyTeam(minute, 1, { secondsPerDish: 50 }, 1).score).toBe(20);
  });

  it("loses points for orders it leaves too long", () => {
    const hurried = {
      ...level,
      profiles: { ...level.profiles, "4": { ...level.profiles["4"], deadlineMultiplier: 1 } },
    };
    const team = { secondsPerDish: 40 };
    const slow = playSteadyTeam(hurried, 4, team, 1);
    expect(slow.expired).toBeGreaterThan(0);
    expect(slow.score).toBeLessThan(playSteadyTeam(level, 4, team, 1).score);
  });

  it("serves no order sooner than a team can make it", () => {
    // Orders at 0, 3, 53, 98 (none was open) and 103 s: dishes at 45, 55, 98, 143 and 153 s.
    const team = { secondsPerDish: 10, leastSeconds: 45 };
    expect(playSteadyTeam(level, 1, team, 1).served).toBe(5);
    expect(playSteadyTeam(level, 1, { secondsPerDish: 10 }, 1).served).toBe(17);
  });

  it("counts the combo no higher than told", () => {
    // Dishes at 20, 40, 60 and 80 s, with tips of 12, 8, 12 and 12.
    const team = { secondsPerDish: 20 };
    const short = { ...level, durationSeconds: 90 };
    const none = playSteadyTeam(short, 1, { ...team, mostCombo: 1 }, 1);
    const some = playSteadyTeam(short, 1, { ...team, mostCombo: 1.5 }, 1);
    const full = playSteadyTeam(short, 1, team, 1);
    expect(none.served).toBe(full.served);
    // The first tip counts once, each later one half as much again, or two, three and four times.
    expect(some.score - none.score).toBe((8 + 12 + 12) / 2);
    expect(full.score - none.score).toBe(8 + 2 * 12 + 3 * 12);
  });
});
