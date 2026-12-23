import { describe, expect, it } from "vitest";
import { MIN_CAR_OFFSET_SECONDS } from "./schema";
import { TUNING } from "./tuning";

const ticks = (s: number): number => Math.round(s * 60);

describe("TUNING", () => {
  it("equals the specified values", () => {
    expect(TUNING).toEqual({
      chefRadius: 0.35,
      walkSpeed: 4.2,
      acceleration: 40,
      dashSpeed: 11,
      dashSeconds: 0.15,
      dashCooldownSeconds: 0.6,
      chefPushFraction: 0.5,
      targetRange: 1.1,
      targetHalfAngleDeg: 60,
      dropReach: 0.75,
      extinguisherRange: 2.0,
      throwSpeed: 8,
      throwRange: 5,
      catchRadius: 0.5,
      burnWarnSeconds: 4,
      burnSeconds: 8,
      igniteSeconds: 6,
      fireSpreadSeconds: 10,
      extinguishSeconds: 1.5,
      dirtyReturnSeconds: 7,
      washSeconds: 2.5,
      equipmentRespawnSeconds: 3,
      countdownSeconds: 3,
      secondOrderDelaySeconds: 3,
      repeatRecipeWeightFactor: 0.35,
      disconnectDropSeconds: 3,
      walkerRadius: 0.3,
      walkerPushMax: 0.12,
      carSpeed: 7,
      carWarnSeconds: 2,
      carHitMargin: 0.2,
      knockoutSeconds: 2,
      plankTurnSeconds: 0.8,
      rumbleSeconds: 3,
      emberFallSeconds: 1.5,
      emberStaggerSeconds: 0.4,
      floorFireSeconds: 30,
      tipHigh: 12,
      tipMid: 8,
      tipLow: 4,
      maxCombo: 4,
      expiryPenalty: 10,
    });
  });

  it("is frozen", () => {
    expect(Object.isFrozen(TUNING)).toBe(true);
  });

  it("converts to whole ticks", () => {
    expect(ticks(TUNING.dashSeconds)).toBe(9);
    expect(ticks(TUNING.dashCooldownSeconds)).toBe(36);
    expect(ticks(TUNING.burnWarnSeconds)).toBe(240);
    expect(ticks(TUNING.burnSeconds)).toBe(480);
    expect(ticks(TUNING.burnSeconds + TUNING.igniteSeconds)).toBe(840);
    expect(ticks(TUNING.fireSpreadSeconds)).toBe(600);
    expect(ticks(TUNING.extinguishSeconds)).toBe(90);
    expect(ticks(TUNING.washSeconds)).toBe(150);
    expect(ticks(TUNING.dirtyReturnSeconds)).toBe(420);
    expect(ticks(TUNING.countdownSeconds)).toBe(180);
    expect(ticks(TUNING.equipmentRespawnSeconds)).toBe(180);
    expect(ticks(TUNING.secondOrderDelaySeconds)).toBe(180);
    expect(ticks(TUNING.disconnectDropSeconds)).toBe(180);
    expect(ticks(TUNING.carWarnSeconds)).toBe(120);
    expect(ticks(TUNING.knockoutSeconds)).toBe(120);
    expect(ticks(TUNING.plankTurnSeconds)).toBe(48);
    expect(ticks(TUNING.rumbleSeconds)).toBe(180);
    expect(ticks(TUNING.emberFallSeconds)).toBe(90);
    expect(ticks(TUNING.emberStaggerSeconds)).toBe(24);
    expect(ticks(TUNING.floorFireSeconds)).toBe(1800);
  });

  it("leaves 3 seconds before the warning of a lane's first car", () => {
    expect(MIN_CAR_OFFSET_SECONDS).toBe(TUNING.carWarnSeconds + 3);
  });
});
