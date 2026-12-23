import { useLayoutEffect, type RefObject } from "react";
import { deaden, motionOn, playMotion } from "../ui/motion";
import { MOTION_MS } from "../ui/theme";
import styles from "./handover.module.css";

/**
 * What a screen has while it is not worth looking at yet: a loading text that has not waited long, a
 * backdrop whose picture is not here. The screen before it is shown meanwhile.
 */
const NOT_READY = "[data-waiting]";
/** The longest the screen before is shown for a next one that is not ready. */
export const HOLD_MS = 300;
/** How often a next screen that is not ready is looked at again. */
const LOOK_MS = 16;

/** Whether a node is one of the pictures of old screens, which come and go beside the real one. */
const isPicture = (node: Node): boolean =>
  node instanceof HTMLElement && node.dataset.handover !== undefined;

/**
 * Cross-fades the one screen inside `host` to the next. The next is in place and takes the keyboard
 * from the moment React puts it there; this only leaves the old one on the page over it, dead
 * (`deaden`), until the next has something to show (300 ms at most), and then fades it out. The next
 * takes the pointer when the fade starts. Under reduced motion there is no picture.
 */
export class Handover {
  /** How far things were scrolled: an element forgets it when it leaves the page. */
  private readonly scrolled = new Map<Element, { top: number; left: number }>();
  private pageTop = 0;
  /** The old screen that is still whole; those that fade are not kept track of. */
  private held: HTMLElement | null = null;
  private heldSince = 0;
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private readonly observer = new MutationObserver((records) => this.changed(records));

  constructor(
    private readonly host: HTMLElement,
    /** `page`: the screens fill the window. `part`: they are a part of one, where `host` is. */
    private readonly size: "page" | "part",
  ) {}

  start(): void {
    this.observer.observe(this.host, { childList: true });
    document.addEventListener("scroll", this.onScroll, { capture: true, passive: true });
  }

  stop(): void {
    this.observer.disconnect();
    document.removeEventListener("scroll", this.onScroll, { capture: true });
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    for (const el of [...this.host.children]) if (isPicture(el)) el.remove();
    this.held = null;
  }

  private readonly onScroll = (e: Event): void => {
    const el = e.target;
    if (el === document) this.pageTop = window.scrollY;
    else if (el instanceof Element && this.host.contains(el))
      this.scrolled.set(el, { top: el.scrollTop, left: el.scrollLeft });
  };

  private later(ms: number, run: () => void): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      run();
    }, ms);
    this.timers.add(timer);
  }

  /** Called after React's change and before the browser draws it. */
  private changed(records: MutationRecord[]): void {
    const gone = records
      .flatMap((r) => [...r.removedNodes])
      .filter((n): n is HTMLElement => n instanceof HTMLElement && !n.isConnected && !isPicture(n));
    // While a screen is held nothing after it has been seen, so it is the one to fade from.
    if (gone.length > 0 && this.held === null && motionOn()) this.hold(gone);
    if (gone.length > 0) this.scrolled.clear();
    this.look();
  }

  private hold(gone: HTMLElement[]): void {
    const picture = document.createElement("div");
    picture.className = styles[this.size] ?? "";
    picture.dataset.handover = "";
    const stage = document.createElement("div");
    stage.append(...gone);
    picture.append(stage);
    if (this.size === "page") stage.style.top = `${-this.pageTop}px`;
    deaden(stage);
    picture.setAttribute("aria-hidden", "true");
    // While it is whole nobody sees the next screen: a press meant for the old one goes nowhere, and
    // leaves the focus where it is.
    picture.addEventListener("mousedown", (e) => e.preventDefault());
    // Under those that already fade: what was seen is them over this.
    this.host.insertBefore(picture, [...this.host.children].find(isPicture) ?? null);
    for (const [el, { top, left }] of this.scrolled) {
      el.scrollTop = top;
      el.scrollLeft = left;
    }
    this.pageTop = window.scrollY;
    this.held = picture;
    this.heldSince = Date.now();
  }

  /** Lets the held screen go once the next one has something to show. */
  private look(): void {
    const picture = this.held;
    if (picture === null) return;
    const next = [...this.host.children].filter((el) => !isPicture(el));
    const ready =
      next.length > 0 &&
      !next.some((el) => el.matches(NOT_READY) || el.querySelector(NOT_READY) !== null);
    if (!ready && Date.now() - this.heldSince < HOLD_MS) {
      this.later(LOOK_MS, () => {
        if (this.held === picture) this.look();
      });
      return;
    }
    this.held = null;
    // Over the next screen's first picture, not while the browser still draws it: that can take long.
    let going = false;
    const go = () => {
      if (going || !picture.isConnected) return;
      going = true;
      picture.style.pointerEvents = "none";
      playMotion(picture, [{ opacity: 1 }, { opacity: 0 }], { fill: "both" });
      this.later(MOTION_MS.base, () => picture.remove());
    };
    requestAnimationFrame(() => requestAnimationFrame(go));
    // No frame comes in a window that is not shown.
    this.later(HOLD_MS, go);
  }
}

/** Cross-fades what follows one another as the child of `ref`'s element. */
export function useHandover(ref: RefObject<HTMLElement | null>, size: "page" | "part"): void {
  useLayoutEffect(() => {
    const host = ref.current;
    if (host === null) return undefined;
    const handover = new Handover(host, size);
    handover.start();
    return () => handover.stop();
  }, [ref, size]);
}
