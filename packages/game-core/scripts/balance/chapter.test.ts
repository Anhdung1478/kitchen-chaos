import { CHAPTERS, getLevel, getRecipe } from "@kc/game-content";
import { PLAYER_COUNTS } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { tuning } from "../../src/content";
import { FIRST_STAR, estimateLevel } from "./model";
import { playSteadyTeam, worstSteadyMatch } from "./steadyTeam";

describe.each(CHAPTERS.map((c) => [c.id, c] as const))("chapter %s", (_id, chapter) => {
  const stages = chapter.stages.map(getLevel);

  it.each(PLAYER_COUNTS)("%i players: every stage is harder than the one before", (players) => {
    const estimates = stages.map((s) => estimateLevel(s, players));
    for (const [i, e] of estimates.entries()) {
      const before = estimates[i - 1];
      if (before === undefined) continue;
      // More work in an order, more of the team's time asked for, less time for each order.
      expect(e.labourSeconds, e.levelId).toBeGreaterThan(before.labourSeconds);
      expect(e.load, e.levelId).toBeGreaterThan(before.load);
      expect(e.deadlineSeconds, e.levelId).toBeLessThan(before.deadlineSeconds);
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
    expect(worstSteadyMatch(level, n, slowSecondsPerDish).score).toBeGreaterThanOrEqual(first);
  });

  it.each(cases)("$id, $n players: no order expires for an average team", ({ level, n }) => {
    const { soloOrderSeconds } = estimateLevel(level, n);
    expect(worstSteadyMatch(level, n, soloOrderSeconds / n).expired).toBe(0);
  });
});

describe.each(PLAYER_COUNTS)("the whole campaign, %i players", (players) => {
  type Estimate = ReturnType<typeof estimateLevel>;
  const chapters = CHAPTERS.map((c) => {
    const stages = c.stages.map((id) => estimateLevel(getLevel(id), players));
    const start = stages[0];
    const end = stages[stages.length - 1];
    if (start === undefined || end === undefined) throw new Error("an empty chapter");
    return { start, end };
  });
  /** Seconds of deadline for each second of work: comparable between kitchens of different sizes. */
  const slack = (e: Estimate): number => e.deadlineSeconds / e.labourSeconds;

  it("starts and ends each chapter harder than the chapter before, with a step back between", () => {
    for (const [i, { start, end }] of chapters.entries()) {
      const before = chapters[i - 1];
      if (before === undefined) continue;
      expect(start.labourSeconds, start.levelId).toBeGreaterThan(before.start.labourSeconds);
      expect(start.load, start.levelId).toBeGreaterThan(before.start.load);
      expect(slack(start), start.levelId).toBeLessThan(slack(before.start));

      expect(end.load, end.levelId).toBeGreaterThan(before.end.load);
      expect(slack(end), end.levelId).toBeLessThan(slack(before.end));

      expect(start.load, start.levelId).toBeLessThan(before.end.load);
      expect(slack(start), start.levelId).toBeGreaterThan(slack(before.end));
    }
  });
});

describe("playSteadyTeam", () => {
  const level = getLevel("first-grill");

  it("serves one dish every so many seconds until the end", () => {
    // 180 s: dishes at 40, 80, 120 and 160 s.
    expect(playSteadyTeam(level, 1, 40, 1)).toMatchObject({ served: 4, expired: 0 });
    expect(playSteadyTeam(level, 1, 200, 1)).toMatchObject({ score: 0, served: 0 });
  });

  it("scores with the engine's tips and combo", () => {
    // One pork bánh mì (12) after 100 of its 188 s: the middle tip (8), no combo yet.
    expect(playSteadyTeam(level, 1, 100, 1).score).toBe(20);
  });

  it("loses points for orders it leaves too long", () => {
    const hurried = {
      ...level,
      profiles: { ...level.profiles, "4": { ...level.profiles["4"], deadlineMultiplier: 1 } },
    };
    const slow = playSteadyTeam(hurried, 4, 40, 1);
    expect(slow.expired).toBeGreaterThan(0);
    expect(slow.score).toBeLessThan(playSteadyTeam(level, 4, 40, 1).score);
  });
});
