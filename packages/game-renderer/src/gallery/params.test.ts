import { describe, expect, it } from "vitest";
import { COOK_METHODS, INGREDIENT_LOOKS } from "../keys";
import {
  DEFAULT_GALLERY_PARAMS,
  GALLERY_LOOKS,
  formatGalleryParams,
  hasTimeParam,
  parseGalleryParams,
  type GalleryParams,
} from "./params";

describe("parseGalleryParams", () => {
  it("gives the documented defaults for an empty query", () => {
    expect(parseGalleryParams("")).toEqual({
      view: "grid",
      family: "all",
      looks: "all",
      keys: null,
      theme: "starter-kitchen",
      quality: "high",
      px: null,
      t: 0,
      onCounter: false,
      level: null,
    });
    expect(parseGalleryParams("?")).toEqual(DEFAULT_GALLERY_PARAMS);
  });

  it("reads every parameter", () => {
    const p = parseGalleryParams(
      "?view=grid&family=ingredient&looks=raw,burnt&px=50&theme=night-market&quality=low&t=1.5&onCounter=1&level=test-kitchen&keys=chef:tomato,station:counter",
    );
    expect(p).toEqual({
      view: "grid",
      family: "ingredient",
      looks: ["raw", "burnt"],
      keys: ["chef:tomato", "station:counter"],
      theme: "night-market",
      quality: "low",
      px: 50,
      t: 1.5,
      onCounter: true,
      level: "test-kitchen",
    });
  });

  it("accepts a query without the question mark", () => {
    expect(parseGalleryParams("px=70").px).toBe(70);
  });

  it("falls back to the defaults for unknown values", () => {
    const p = parseGalleryParams(
      "?family=spaceship&looks=nope,never&theme=moon&quality=ultra&px=abc&t=soon&onCounter=maybe&level=x&keys=bogus,also:bogus",
    );
    expect(p).toEqual(DEFAULT_GALLERY_PARAMS);
  });

  it("keeps the valid part of a mixed list and drops duplicates", () => {
    const p = parseGalleryParams("?looks=raw,nope,raw,burnt&keys=chef:tomato,bogus,chef:tomato");
    expect(p.looks).toEqual(["raw", "burnt"]);
    expect(p.keys).toEqual(["chef:tomato"]);
  });

  it("never throws on hostile input and keeps numbers in range", () => {
    const hostile = [
      "?view=" + "x".repeat(5000),
      "?view=<script>alert(1)</script>",
      "?view=../../etc/passwd",
      "?px=1e999",
      "?px=-5",
      "?px=0",
      "?px=NaN",
      "?px=1e9",
      "?t=-100",
      "?t=1e308",
      "?t=Infinity",
      "?t=NaN",
      "?keys=" + Array.from({ length: 5000 }, () => "chef:tomato").join(","),
      "?%E0%A4%A",
      "?&&&===&",
      "?looks=",
      "?a=1&a=2&view=",
    ];
    for (const query of hostile) {
      const p = parseGalleryParams(query);
      expect(p.view).toMatch(/^[a-z0-9-]{1,32}$/);
      expect(p.t).toBeGreaterThanOrEqual(0);
      expect(p.t).toBeLessThanOrEqual(60);
      if (p.px !== null) {
        expect(p.px).toBeGreaterThanOrEqual(10);
        expect(p.px).toBeLessThanOrEqual(240);
      }
      if (p.keys !== null) expect(p.keys.length).toBeLessThanOrEqual(200);
    }
    expect(parseGalleryParams("?px=1e9").px).toBe(240);
    expect(parseGalleryParams("?px=1").px).toBe(10);
    expect(parseGalleryParams("?px=NaN").px).toBeNull();
    expect(parseGalleryParams("?t=1e308").t).toBe(60);
    expect(parseGalleryParams("?view=<b>").view).toBe("grid");
  });

  it("tells whether a time was asked for", () => {
    expect(hasTimeParam("?t=0")).toBe(true);
    expect(hasTimeParam("px=50&t=2")).toBe(true);
    expect(hasTimeParam("?px=50")).toBe(false);
    expect(hasTimeParam("")).toBe(false);
  });
});

describe("formatGalleryParams", () => {
  it("writes nothing for the defaults", () => {
    expect(formatGalleryParams({})).toBe("");
    expect(formatGalleryParams(DEFAULT_GALLERY_PARAMS)).toBe("");
  });

  it("round-trips the defaults and non-defaults", () => {
    const samples: GalleryParams[] = [
      DEFAULT_GALLERY_PARAMS,
      parseGalleryParams("?view=grid&family=ingredient&looks=raw,burnt&px=50&theme=night-market"),
      parseGalleryParams("?looks=cooked,cooked:fry&quality=medium&t=2.25&onCounter=1"),
      parseGalleryParams("?keys=station:counter,dish:ramen&level=floating-restaurant&px=33.5"),
      {
        ...DEFAULT_GALLERY_PARAMS,
        view: "chefs-anim",
        family: "station",
        theme: "test-kitchen",
        quality: "low",
        px: 120,
        t: 60,
      },
    ];
    for (const p of samples) {
      expect(parseGalleryParams(formatGalleryParams(p))).toEqual(p);
    }
  });

  it("round-trips a query string", () => {
    const q = "?family=ingredient&looks=raw,burnt&theme=night-market&px=50";
    expect(formatGalleryParams(parseGalleryParams(q))).toBe(q);
  });

  it("applies a partial over the defaults", () => {
    const text = formatGalleryParams({ view: "level", level: "night-market", px: 60 });
    expect(parseGalleryParams(text)).toEqual({
      ...DEFAULT_GALLERY_PARAMS,
      view: "level",
      level: "night-market",
      px: 60,
    });
  });

  it("knows every look the keys define", () => {
    const defined = new Set<string>([
      "raw",
      "chopped",
      "cooked",
      "burnt",
      ...COOK_METHODS.map((m) => `cooked:${m}`),
    ]);
    expect(new Set(GALLERY_LOOKS)).toEqual(defined);
    for (const looks of Object.values(INGREDIENT_LOOKS)) {
      for (const look of looks) expect(GALLERY_LOOKS).toContain(look);
    }
    const p = parseGalleryParams(`?looks=${GALLERY_LOOKS.map(encodeURIComponent).join(",")}`);
    expect(p.looks).toEqual([...GALLERY_LOOKS]);
  });

  it("encodes values and can always write the view and the time", () => {
    expect(formatGalleryParams({ keys: ["a b&c=d", "chef:tomato"] })).toBe(
      "?keys=a%20b%26c%3Dd,chef%3Atomato",
    );
    expect(formatGalleryParams({}, { always: ["view", "t"] })).toBe("?view=grid&t=0");
    const q = formatGalleryParams(
      { keys: ["chef:tomato", "dish:ramen"], t: 2 },
      { always: ["view"] },
    );
    expect(parseGalleryParams(q).keys).toEqual(["chef:tomato", "dish:ramen"]);
  });
});
