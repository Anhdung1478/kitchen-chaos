import { prefersReducedMotion } from "../scene/reducedMotion";
import { MOTION_MS } from "./theme";

// Motion that a stylesheet cannot do alone: a slide from where a thing just was, and the fade of a
// thing that React has already taken out. Nothing waits for any of it, and under reduced motion (or
// without the Web Animations API) none of it runs: everything is simply in its place.

/** The curves of tokens.css: out for what enters or moves, in for what leaves. */
export const EASE_OUT = "cubic-bezier(0.22, 1, 0.36, 1)";
export const EASE_IN = "cubic-bezier(0.5, 0, 0.75, 0)";

/** Whether things may move right now. */
export function motionOn(): boolean {
  return typeof Element.prototype.animate === "function" && !prefersReducedMotion();
}

/** Plays keyframes on an element; null when nothing may move. */
export function playMotion(
  el: Element,
  keyframes: Keyframe[],
  options: KeyframeAnimationOptions = {},
): Animation | null {
  if (!motionOn()) return null;
  return el.animate(keyframes, {
    duration: MOTION_MS.base,
    easing: EASE_OUT,
    fill: "backwards",
    ...options,
  });
}

/** How far an animation has come, 0 to 1 with its easing; 1 when it is over or never ran. */
export function progressOf(animation: Animation | null): number {
  return animation?.effect?.getComputedTiming().progress ?? 1;
}

/**
 * Lets an element slide to each new place along one axis. A move that comes while the last one is
 * still running starts from where the element is seen, so it never jumps.
 */
export class Glide {
  private from = 0;
  private animation: Animation | null = null;

  constructor(private readonly axis: "X" | "Y") {}

  /** The element's place changed: `by` is the old place minus the new one, in px. */
  move(el: Element, by: number, options?: KeyframeAnimationOptions): void {
    const from = by + this.from * (1 - progressOf(this.animation));
    this.animation?.cancel();
    this.from = from;
    this.animation =
      Math.abs(from) < 0.5
        ? null
        : playMotion(
            el,
            [{ transform: `translate${this.axis}(${from}px)` }, { transform: "none" }],
            options,
          );
  }

  /** Milliseconds until the element is in its place. */
  msLeft(): number {
    const animation = this.animation;
    if (animation === null || animation.playState !== "running") return 0;
    const end = Number(animation.effect?.getComputedTiming().endTime ?? 0);
    return Math.max(0, end - Number(animation.currentTime ?? 0));
  }
}

const NAMES = ["id", "data-testid", "aria-labelledby", "aria-modal", "name"];

/**
 * Makes an element a picture: it takes no press and no focus, says nothing, and no test or label finds
 * it. The roles stay, for the styles that go by them; what is hidden from everybody has none.
 */
export function deaden(picture: HTMLElement): void {
  for (const el of [picture, ...picture.querySelectorAll<HTMLElement>("*")])
    for (const name of NAMES) el.removeAttribute(name);
  // A page has one h1, and it is the living one.
  for (const h1 of picture.querySelectorAll("h1")) {
    const title = document.createElement("div");
    for (const { name, value } of h1.attributes) title.setAttribute(name, value);
    title.append(...h1.childNodes);
    h1.replaceWith(title);
  }
  picture.setAttribute("aria-hidden", "true");
  picture.setAttribute("inert", "");
  picture.classList.add("kc-leaving");
}

/** Fades out a dead picture (`deaden`) of an element that has just left the page. */
export function fadeAway(
  gone: HTMLElement,
  into: HTMLElement,
  {
    style,
    scrolled,
  }: { style?: Partial<CSSStyleDeclaration>; scrolled?: Map<Element, number> } = {},
): void {
  if (!motionOn()) return;
  const picture = gone.cloneNode(true) as HTMLElement;
  const copies = [picture, ...picture.querySelectorAll<HTMLElement>("*")];
  deaden(picture);
  Object.assign(picture.style, style);
  into.append(picture);
  if (scrolled && scrolled.size > 0) {
    [gone, ...gone.querySelectorAll("*")].forEach((el, i) => {
      const top = scrolled.get(el);
      if (top !== undefined) (copies[i] as HTMLElement).scrollTop = top;
    });
  }
  playMotion(picture, [{ opacity: 1 }, { opacity: 0 }], {
    duration: MOTION_MS.fast,
    easing: EASE_IN,
    fill: "both",
  });
  setTimeout(() => picture.remove(), MOTION_MS.fast);
}
