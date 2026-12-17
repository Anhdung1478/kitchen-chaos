import { describe, expect, it } from "vitest";
import { COOKWARE_DEFS, isCookwareDef } from "./cookware";

describe("isCookwareDef", () => {
  it("is true for the pot, the pan and the steamer only", () => {
    expect([...COOKWARE_DEFS]).toEqual(["pot", "pan", "steamer"]);
    expect(["pot", "pan", "steamer", "plate", "bowl", "rice"].map(isCookwareDef)).toEqual([
      true,
      true,
      true,
      false,
      false,
      false,
    ]);
  });
});
