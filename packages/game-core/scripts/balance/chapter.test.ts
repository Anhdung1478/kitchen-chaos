import { CHAPTERS, getLevel, getRecipe } from "@kc/game-content";
import { PLAYER_COUNTS } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { tuning } from "../../src/content";
import { estimateLevel } from "./model";

/** The chapters whose stages are built and tuned; add a chapter here when its stages are done. */
const TUNED = CHAPTERS.filter((c) => c.id === "starter-kitchen");

describe.each(TUNED.map((c) => [c.id, c] as const))("chapter %s", (_id, chapter) => {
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

  const cases = stages.flatMap((s) => PLAYER_COUNTS.map((n) => ({ id: s.id, n, level: s })));

  it.each(cases)("$id, $n players: has the stars of the model", ({ level, n }) => {
    const e = estimateLevel(level, n);
    expect(e.current).toEqual(e.suggested);
  });

  it.each(cases)("$id, $n players: one served dish is not enough for a star", ({ level, n }) => {
    const best = Math.max(...level.menu.map((id) => getRecipe(id).baseScore + tuning().tipHigh));
    expect(level.profiles[n].starThresholds[0]).toBeGreaterThan(best);
  });

  it.each(cases)("$id, $n players: each chef mostly has an order, with time for it", (c) => {
    const e = estimateLevel(c.level, c.n);
    expect(e.ownOrder).toBeGreaterThan(0.7);
    // With the queue full an order waits for its turn; the deadline still covers that.
    const full = c.level.profiles[c.n].maxActiveOrders / c.n;
    expect(e.deadlineSeconds).toBeGreaterThan(e.soloOrderSeconds * Math.max(1, full));
  });
});
