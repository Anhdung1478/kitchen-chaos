import { afterEach, describe, expect, it, vi } from "vitest";
import { prefersReducedMotion, subscribeReducedMotion } from "./reducedMotion";

type Handler = (e: { matches: boolean }) => void;

function stubMedia(initial: boolean) {
  const handlers = new Set<Handler>();
  const queries: string[] = [];
  const mql = {
    matches: initial,
    addEventListener: (_: string, h: Handler) => handlers.add(h),
    removeEventListener: (_: string, h: Handler) => handlers.delete(h),
  };
  vi.stubGlobal("matchMedia", (q: string) => {
    queries.push(q);
    return mql;
  });
  return {
    handlers,
    queries,
    fire(matches: boolean) {
      mql.matches = matches;
      for (const h of [...handlers]) h({ matches });
    },
  };
}

describe("reduced motion preference", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reads the operating system's prefers-reduced-motion: reduce query", () => {
    const media = stubMedia(true);
    expect(prefersReducedMotion()).toBe(true);
    expect(media.queries).toEqual(["(prefers-reduced-motion: reduce)"]);
  });

  it("is false without matchMedia", () => {
    vi.stubGlobal("matchMedia", undefined);
    expect(prefersReducedMotion()).toBe(false);
    expect(subscribeReducedMotion(() => undefined)()).toBeUndefined();
  });

  it("tells a subscriber about changes until it unsubscribes", () => {
    const media = stubMedia(false);
    const seen: boolean[] = [];
    const off = subscribeReducedMotion((on) => seen.push(on));
    media.fire(true);
    media.fire(false);
    off();
    media.fire(true);
    expect(seen).toEqual([true, false]);
    expect(media.handlers.size).toBe(0);
  });
});
