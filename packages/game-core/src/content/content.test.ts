import { TUNING } from "@kc/game-content";
import { afterEach, describe, expect, it } from "vitest";
import { FIXTURE_CONTENT } from "../testing/content";
import { content, setContentSource, ticks, transitionFor, tuning } from "./index";

afterEach(() => {
  setContentSource(null);
});

describe("content source", () => {
  it("returns the installed source while one is installed", () => {
    setContentSource(FIXTURE_CONTENT);
    expect(content()).toBe(FIXTURE_CONTENT);
    expect(tuning().walkSpeed).toBe(4.2);
  });

  it("restores the default source on null", () => {
    setContentSource(FIXTURE_CONTENT);
    setContentSource(null);
    expect(content()).not.toBe(FIXTURE_CONTENT);
  });

  it("builds the default source from the real content", () => {
    setContentSource(null);
    expect(content().tuning).toBe(TUNING);
    expect(() => content().ingredient("nope")).toThrow(/^unknown ingredient: nope$/);
    expect(content().cookware("pan").capacity).toBe(1);
  });

  it("throws the content message for an unknown fixture ingredient", () => {
    expect(() => FIXTURE_CONTENT.ingredient("nope")).toThrow(/^unknown ingredient: nope$/);
  });
});

describe("ticks", () => {
  it("rounds seconds to whole ticks at the shared tick rate", () => {
    expect(ticks(1.5)).toBe(90);
    expect(ticks(0.15)).toBe(9);
    expect(ticks(2.5)).toBe(150);
    expect(ticks(0.6)).toBe(36);
  });
});

describe("transitionFor", () => {
  it("finds the transition whose from and via both match", () => {
    const pork = FIXTURE_CONTENT.ingredient("pork");
    expect(transitionFor(pork, "raw", "chop")?.seconds).toBe(2);
    expect(transitionFor(pork, "chopped", "grill")?.seconds).toBe(8);
    expect(transitionFor(pork, "raw", "grill")).toBeUndefined();
  });
});
