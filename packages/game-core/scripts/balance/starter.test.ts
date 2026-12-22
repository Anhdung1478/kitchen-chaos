import { getLevel } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { estimateLevel } from "./model";

const STARTER_KITCHEN = getLevel("starter-kitchen");

/** The orders the level schedules for this many players, whatever the team does. */
function scheduled(players: 1 | 2 | 3 | 4): number {
  return Math.ceil(
    STARTER_KITCHEN.durationSeconds / STARTER_KITCHEN.profiles[players].orderInterval,
  );
}

describe("Starter Kitchen order supply", () => {
  it.each([1, 2, 3] as const)("%i players: the average team is not short of orders", (players) => {
    const estimate = estimateLevel(STARTER_KITCHEN, players);
    expect(estimate.bottleneck).not.toBe("order supply");
    expect(estimate.ordersAverage).toBeLessThanOrEqual(scheduled(players));
  });

  // The model's average team of 4 can make 18 dishes, which needs an interval of 14 s or less:
  // faster than the 15 s before Milestone 10. The interval stays slower than that, so the supply
  // costs the team two dishes: 15 orders are scheduled and it serves 16 (docs/balance.md).
  it("4 players: the supply still limits the average team, which serves one order more than scheduled", () => {
    const estimate = estimateLevel(STARTER_KITCHEN, 4);
    expect(estimate.bottleneck).toBe("order supply");
    expect(estimate.ordersAverage - scheduled(4)).toBe(1);
  });
});
