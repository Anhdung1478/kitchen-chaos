import { afterEach, describe, expect, it } from "vitest";
import { blockoutCount, reportBlockouts } from "./graphicsInfo";

afterEach(() => {
  reportBlockouts("a", 0);
  reportBlockouts("b", 0);
});

describe("blockout count", () => {
  it("sums what each layer reports and forgets a layer that reports zero", () => {
    expect(blockoutCount()).toBe(0);
    reportBlockouts("a", 2);
    reportBlockouts("b", 3);
    expect(blockoutCount()).toBe(5);
    reportBlockouts("a", 1);
    expect(blockoutCount()).toBe(4);
    reportBlockouts("b", 0);
    expect(blockoutCount()).toBe(1);
  });
});
