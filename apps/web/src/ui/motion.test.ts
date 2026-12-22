import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EASE_IN, EASE_OUT, fadeAway, Glide } from "./motion";

/** jsdom has no Web Animations: these stand still at `progress`. */
function stubAnimate() {
  const state = { progress: 0 };
  const calls: Keyframe[][] = [];
  Element.prototype.animate = function (keyframes: unknown) {
    calls.push(keyframes as Keyframe[]);
    return {
      cancel: () => undefined,
      playState: "running",
      currentTime: 60,
      effect: { getComputedTiming: () => ({ progress: state.progress, endTime: 180 }) },
    } as unknown as Animation;
  } as typeof Element.prototype.animate;
  return { state, calls };
}

afterEach(() => {
  delete (Element.prototype as { animate?: unknown }).animate;
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe("motion", () => {
  it("has the curves of tokens.css", () => {
    const css = readFileSync(join(import.meta.dirname, "tokens.css"), "utf8");
    expect(css).toContain(`--kc-ease-out: ${EASE_OUT};`);
    expect(css).toContain(`--kc-ease-in: ${EASE_IN};`);
  });

  it("slides from the old place, and from where it is seen when moved again on the way", () => {
    const { state, calls } = stubAnimate();
    const glide = new Glide("X");
    const el = document.createElement("div");
    glide.move(el, 210);
    expect(calls[0]?.[0]).toEqual({ transform: "translateX(210px)" });
    expect(glide.msLeft()).toBe(120);
    state.progress = 0.5;
    glide.move(el, 210);
    expect(calls[1]?.[0]).toEqual({ transform: "translateX(315px)" });
  });

  it("leaves a dead picture of what is gone for 120 ms", () => {
    vi.useFakeTimers();
    stubAnimate();
    const gone = document.createElement("div");
    gone.innerHTML = '<p id="a" role="alert" data-testid="b">Text</p>';
    fadeAway(gone, document.body);
    const picture = document.body.firstElementChild as HTMLElement;
    expect(picture).toHaveAttribute("inert");
    expect(picture).toHaveAttribute("aria-hidden", "true");
    expect(picture.querySelector("[id], [role], [data-testid]")).toBeNull();
    vi.advanceTimersByTime(120);
    expect(document.body.childElementCount).toBe(0);
  });

  it("does nothing under reduced motion", () => {
    const { calls } = stubAnimate();
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    new Glide("X").move(document.createElement("div"), 210);
    fadeAway(document.createElement("div"), document.body);
    expect(calls).toHaveLength(0);
    expect(document.body.childElementCount).toBe(0);
  });
});
