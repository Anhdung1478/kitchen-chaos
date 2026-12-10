import { describe, expect, it } from "vitest";
import { CONTAINERS, COOKWARE } from "./cookware";

describe("COOKWARE and CONTAINERS", () => {
  it("lists pot, pan and steamer", () => {
    expect(COOKWARE.map((c) => [c.id, c.nameKey, c.method, c.capacity])).toEqual([
      ["pot", "cookware.pot", "boil", 4],
      ["pan", "cookware.pan", "fry", 1],
      ["steamer", "cookware.steamer", "steam", 2],
    ]);
  });

  it("lists plate and bowl with their stacks", () => {
    expect(CONTAINERS.map((c) => [c.id, c.nameKey, c.stack])).toEqual([
      ["plate", "container.plate", "plate-stack"],
      ["bowl", "container.bowl", "bowl-stack"],
    ]);
  });

  it("is frozen", () => {
    expect(Object.isFrozen(COOKWARE)).toBe(true);
    expect(Object.isFrozen(COOKWARE[0])).toBe(true);
    expect(Object.isFrozen(CONTAINERS)).toBe(true);
    expect(Object.isFrozen(CONTAINERS[0])).toBe(true);
  });
});
