import { describe, expect, it } from "vitest";
import { deepFreeze } from "./freeze";

describe("deepFreeze", () => {
  it("freezes objects, arrays and nested objects", () => {
    const value = { a: [1, { b: 2 }] };
    const result = deepFreeze(value);
    expect(Object.isFrozen(value)).toBe(true);
    expect(Object.isFrozen(value.a)).toBe(true);
    expect(Object.isFrozen(value.a[1])).toBe(true);
    expect(result).toBe(value);
    expect(() => value.a.push(3)).toThrow(TypeError);
  });

  it("returns primitives and already-frozen values unchanged", () => {
    expect(deepFreeze(5)).toBe(5);
    expect(deepFreeze(null)).toBe(null);
    const frozen = Object.freeze({ a: 1 });
    expect(deepFreeze(frozen)).toBe(frozen);
  });
});
