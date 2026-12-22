import { listStages } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { createContentCatalog, createStaticCatalog } from "./catalog";

describe("createStaticCatalog", () => {
  it("knows the six chefs and the stages", () => {
    const catalog = createStaticCatalog("production");
    for (const id of ["tomato", "basil", "blueberry", "mango", "taro", "peach"]) {
      expect(catalog.isChef(id)).toBe(true);
    }
    expect(catalog.isChef("nobody")).toBe(false);
    for (const id of listStages()) expect(catalog.isLevel(id)).toBe(true);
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

describe("createContentCatalog", () => {
  const chefs = ["tomato", "basil", "blueberry", "mango", "taro", "peach", "nobody", ""];
  const levels = [
    "starter-kitchen",
    "night-market",
    "floating-restaurant",
    "test-kitchen",
    "nowhere",
    "",
  ];

  it.each(["test", "development", "production"] as const)(
    "agrees with the static catalog under %s",
    (nodeEnv) => {
      const real = createContentCatalog(nodeEnv);
      const fixed = createStaticCatalog(nodeEnv);
      for (const id of chefs) expect(real.isChef(id)).toBe(fixed.isChef(id));
      for (const id of levels) expect(real.isLevel(id)).toBe(fixed.isLevel(id));
      for (const id of listStages()) expect(fixed.isLevel(id)).toBe(real.isLevel(id));
    },
  );

  it("offers test-kitchen only under test", () => {
    expect(createContentCatalog("test").isLevel("test-kitchen")).toBe(true);
    expect(createContentCatalog("production").isLevel("test-kitchen")).toBe(false);
    expect(createContentCatalog("development").isLevel("test-kitchen")).toBe(false);
  });
});

describe("chefIds", () => {
  it("lists the content chefs in content order, and the static catalog matches", async () => {
    const { CHEFS } = await import("@kc/game-content");
    const ids = CHEFS.map((c) => c.id);
    expect(createContentCatalog("test").chefIds).toEqual(ids);
    expect(createStaticCatalog("test").chefIds).toEqual(ids);
  });
});
