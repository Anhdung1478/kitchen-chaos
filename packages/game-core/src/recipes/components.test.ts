import type { RecipeComponent } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { componentMatches, componentOf } from "./components";
import type { Component } from "./types";

const c = (ingredient: string, state: Component["state"], method: Component["method"] = null) =>
  ({ ingredient, state, method }) satisfies Component;

describe("componentOf", () => {
  it("turns an ingredient item into a component", () => {
    expect(
      componentOf({ kind: "ingredient", def: "rice", state: "cooked", method: "boil" }),
    ).toEqual(c("rice", "cooked", "boil"));
    expect(
      componentOf({ kind: "ingredient", def: "carrot", state: "chopped", method: null }),
    ).toEqual(c("carrot", "chopped"));
  });

  it("returns null for a pot item", () => {
    expect(componentOf({ kind: "pot", def: "pot", state: null, method: null })).toBeNull();
  });

  it("returns null for an ingredient without a state", () => {
    expect(componentOf({ kind: "ingredient", def: "rice", state: null, method: null })).toBeNull();
  });

  it("returns null for other kinds even when they carry a state", () => {
    expect(componentOf({ kind: "plate", def: "plate", state: "raw", method: null })).toBeNull();
  });
});

describe("componentMatches", () => {
  const strict: RecipeComponent = { ingredient: "rice", state: "cooked", method: "boil" };
  const noMethod: RecipeComponent = { ingredient: "carrot", state: "chopped" };

  it("needs the same ingredient, state and method", () => {
    expect(componentMatches(c("rice", "cooked", "boil"), strict)).toBe(true);
    expect(componentMatches(c("rice", "cooked", "fry"), strict)).toBe(false);
    expect(componentMatches(c("rice", "cooked"), strict)).toBe(false);
    expect(componentMatches(c("rice", "raw"), strict)).toBe(false);
    expect(componentMatches(c("egg", "cooked", "boil"), strict)).toBe(false);
  });

  it("a component without a method matches a recipe component without a method", () => {
    expect(componentMatches(c("carrot", "chopped"), noMethod)).toBe(true);
    expect(componentMatches(c("carrot", "raw"), noMethod)).toBe(false);
  });

  it("a recipe component without a method accepts any method", () => {
    const any: RecipeComponent = { ingredient: "rice", state: "cooked" };
    expect(componentMatches(c("rice", "cooked", "fry"), any)).toBe(true);
    expect(componentMatches(c("rice", "cooked"), any)).toBe(true);
  });

  it("a burnt component matches nothing", () => {
    expect(
      componentMatches(c("egg", "burnt", "fry"), {
        ingredient: "egg",
        state: "cooked",
        method: "fry",
      }),
    ).toBe(false);
  });
});
