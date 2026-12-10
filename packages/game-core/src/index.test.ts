import { describe, expect, it } from "vitest";
import { FIXED_DT } from "./index";

describe("@kc/game-core", () => {
  it("derives the fixed step from the shared tick rate", () => {
    expect(FIXED_DT).toBeCloseTo(1 / 60, 12);
  });
});
