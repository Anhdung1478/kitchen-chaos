import { describe, expect, it } from "vitest";
import { createVoicePool } from "./voice-pool";

describe("createVoicePool", () => {
  it("keeps entries in insertion order", () => {
    const pool = createVoicePool<string>(3, () => {});
    pool.add("a", "A");
    pool.add("b", "B");
    expect(pool.size()).toBe(2);
    expect(pool.ids()).toEqual(["a", "b"]);
  });

  it("releases the oldest entry before adding over the cap", () => {
    const released: string[] = [];
    const pool = createVoicePool<string>(2, (t) => released.push(t));
    pool.add("a", "A");
    pool.add("b", "B");
    expect(released).toEqual([]);
    pool.add("c", "C");
    expect(released).toEqual(["A"]);
    expect(pool.ids()).toEqual(["b", "c"]);
    expect(pool.size()).toBe(2);
  });

  it("has already removed the stolen entry when release runs", () => {
    const seen: string[][] = [];
    const pool = createVoicePool<string>(1, () => seen.push(pool.ids()));
    pool.add("a", "A");
    pool.add("b", "B");
    expect(seen).toEqual([[]]);
  });

  it("removes an entry without releasing it", () => {
    const released: string[] = [];
    const pool = createVoicePool<string>(2, (t) => released.push(t));
    pool.add("a", "A");
    pool.add("b", "B");
    pool.remove("a");
    expect(pool.ids()).toEqual(["b"]);
    pool.add("c", "C");
    expect(released).toEqual([]);
    pool.remove("missing");
    expect(pool.size()).toBe(2);
  });

  it("re-adding an id replaces it and makes it the newest", () => {
    const released: string[] = [];
    const pool = createVoicePool<string>(2, (t) => released.push(t));
    pool.add("a", "A");
    pool.add("b", "B");
    pool.add("a", "A2");
    expect(released).toEqual([]);
    expect(pool.ids()).toEqual(["b", "a"]);
    pool.add("c", "C");
    expect(released).toEqual(["B"]);
  });

  it("rejects a cap below 1", () => {
    expect(() => createVoicePool<string>(0, () => {})).toThrow(RangeError);
  });
});
