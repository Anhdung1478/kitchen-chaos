import { describe, expect, it } from "vitest";
import { DEFAULT_CHEF_ID } from "./index";

describe("@kc/game-content", () => {
  it("exports the default chef id", () => {
    expect(DEFAULT_CHEF_ID).toBe("tomato");
  });
});
