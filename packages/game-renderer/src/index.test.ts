import { describe, expect, it } from "vitest";
import { TILE_SIZE } from "./index";

describe("@kc/game-renderer", () => {
  it("uses one world unit per tile", () => {
    expect(TILE_SIZE).toBe(1);
  });
});
