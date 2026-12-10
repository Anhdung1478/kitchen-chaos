import { describe, expect, it } from "vitest";
import { createStaticCatalog } from "./catalog";

describe("createStaticCatalog", () => {
  it("knows the six chefs and the default level", () => {
    const catalog = createStaticCatalog("production");
    for (const id of ["tomato", "basil", "blueberry", "mango", "taro", "peach"]) {
      expect(catalog.isChef(id)).toBe(true);
    }
    expect(catalog.isChef("nobody")).toBe(false);
    expect(catalog.defaultLevelId).toBe("starter-kitchen");
    expect(catalog.isLevel("starter-kitchen")).toBe(true);
    expect(catalog.isLevel("night-market")).toBe(true);
    expect(catalog.isLevel("floating-restaurant")).toBe(true);
  });

  it("offers test-kitchen only when nodeEnv is test", () => {
    expect(createStaticCatalog("test").isLevel("test-kitchen")).toBe(true);
    expect(createStaticCatalog("development").isLevel("test-kitchen")).toBe(false);
    expect(createStaticCatalog("production").isLevel("test-kitchen")).toBe(false);
  });
});
