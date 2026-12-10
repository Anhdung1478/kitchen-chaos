import { describe, expect, it } from "vitest";
import { TICK_RATE } from "./index";

describe("@kc/shared", () => {
  it("exports the simulation tick rate", () => {
    expect(TICK_RATE).toBe(60);
  });
});
