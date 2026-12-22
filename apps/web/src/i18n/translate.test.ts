import { describe, expect, it } from "vitest";
import { en } from "./en";
import {
  CATALOGUES,
  createT,
  createTFrom,
  formatDate,
  formatDuration,
  formatNumber,
} from "./translate";
import type { Messages } from "./types";

describe("createT", () => {
  it("picks the plural form in English", () => {
    const t = createT("en");
    expect(t.plural("common.players", 3)).toBe("3 chefs");
    expect(t.plural("common.players", 1)).toBe("1 chef");
  });

  it("uses one text for every count in Vietnamese", () => {
    const t = createT("vi");
    expect(t.plural("common.players", 1)).toBe("1 đầu bếp");
    expect(t.plural("common.players", 3)).toBe("3 đầu bếp");
  });

  it("formats numeric params for the language", () => {
    expect(createT("en")("common.seconds", { n: 1200 })).toBe("1,200 s");
    expect(createT("vi")("common.seconds", { n: 1200 })).toBe("1.200 giây");
  });

  it("inserts string params and leaves unknown placeholders as typed", () => {
    const t = createT("en");
    expect(t("common.a11y.chefPortrait", { chef: "Tomato" })).toBe("Tomato portrait");
    expect(t("common.a11y.chefPortrait")).toBe("{chef} portrait");
    expect(t("common.a11y.chefPortrait", { other: 1 })).toBe("{chef} portrait");
  });

  it("caches one translator per language and reports its language", () => {
    expect(createT("en")).toBe(createT("en"));
    expect(createT("vi")).not.toBe(createT("en"));
    expect(createT("vi").lang).toBe("vi");
  });

  it("has() tells real keys from made-up ones", () => {
    const t = createT("en");
    expect(t.has("common.save")).toBe(true);
    expect(t.has("common")).toBe(false);
    expect(t.has("common.nope")).toBe(false);
  });

  it("works over a fixture catalogue", () => {
    const fixture: Messages = { ...en, common: { ...en.common, save: "Fixture" } };
    expect(createTFrom(fixture, "en")("common.save")).toBe("Fixture");
  });

  it("does not accept an unknown key at compile time", () => {
    const t = createT("en");
    // @ts-expect-error "common.nope" is not a MessageKey
    expect(t("common.nope")).toBe("common.nope");
  });

  it("has the same keys in both catalogues", () => {
    expect(Object.keys(CATALOGUES.vi.common)).toEqual(Object.keys(CATALOGUES.en.common));
  });
});

describe("formatters", () => {
  it("formats numbers", () => {
    expect(formatNumber(1200, "en")).toBe("1,200");
    expect(formatNumber(1200, "vi")).toBe("1.200");
  });

  it("formats dates in local time", () => {
    const iso = new Date(2026, 11, 10, 21, 30).toISOString();
    expect(formatDate(iso, "en")).toBe("10 Dec 2026, 21:30");
    expect(formatDate(iso, "vi")).toBe("10/12/2026 21:30");
    expect(formatDate(new Date(2027, 0, 5, 3, 0).toISOString(), "vi")).toBe("05/01/2027 03:00");
  });

  it("returns an unparseable date as it came", () => {
    expect(formatDate("not a date", "en")).toBe("not a date");
  });

  it("formats durations", () => {
    expect(formatDuration(270)).toBe("4:30");
    expect(formatDuration(5)).toBe("0:05");
    expect(formatDuration(-3)).toBe("0:00");
  });
});
