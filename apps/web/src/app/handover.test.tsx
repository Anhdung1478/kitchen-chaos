import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HOLD_MS } from "./handover";
import { ScreenTransition } from "./ScreenTransition";

/** jsdom has no Web Animations; without them nothing is left behind (motionOn). */
beforeEach(() => {
  Element.prototype.animate = vi.fn(() => ({ cancel: () => undefined })) as never;
});
afterEach(() => {
  delete (Element.prototype as { animate?: unknown }).animate;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function Screen({ name, waiting = false }: { name: string; waiting?: boolean }) {
  return (
    <main id={name}>
      <h1>{name}</h1>
      {waiting ? <p data-waiting="">...</p> : <button type="button">{`press ${name}`}</button>}
    </main>
  );
}
const at = (name: string, waiting = false) => (
  <ScreenTransition routeKey={name}>
    {name === "" ? null : <Screen name={name} waiting={waiting} />}
  </ScreenTransition>
);
const pictures = () =>
  [...screen.getByTestId("screen-transition").querySelectorAll("[data-handover]")].map(
    (el) => el.textContent,
  );
const fades = () => vi.mocked(Element.prototype.animate).mock.calls.length;
/** React's change is answered in a microtask: before anything is drawn. */
const settle = () => act(async () => undefined);
/** The fade starts once the next screen has been drawn: two frames. */
const drawn = () =>
  act(async () => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
const TWO_FRAMES = 40;

describe("Handover", () => {
  it("leaves a dead picture of the old screen over the new one, which is live at once", async () => {
    const { rerender } = render(at("A"));
    rerender(at("B"));
    expect(screen.getByRole("heading", { name: "B" })).toHaveFocus();
    await settle();
    expect(pictures()).toEqual(["Apress A"]);
    expect(fades()).toBe(0);
    await drawn();
    expect(fades()).toBe(1);
    const picture = document.querySelector("[data-handover]");
    expect(picture?.firstElementChild).toHaveAttribute("inert");
    expect(picture).toHaveAttribute("aria-hidden", "true");
    expect(picture?.querySelector("[id], h1")).toBeNull();
    expect(document.querySelectorAll("h1")).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "press B" }));
    expect(screen.getByRole("button", { name: "press B" })).toHaveFocus();
  });

  it("swallows the presses while it is whole, and lets them through when it fades", async () => {
    const { rerender } = render(at("A"));
    rerender(at("B"));
    await settle();
    const picture = document.querySelector<HTMLElement>("[data-handover]")!;
    // An inert element takes no press, it goes to what is beneath: the cover itself must not be inert.
    expect(picture).not.toHaveAttribute("inert");
    expect(picture.style.pointerEvents).toBe("");
    await userEvent.click(picture);
    expect(screen.getByRole("heading", { name: "B" })).toHaveFocus();
    await drawn();
    expect(picture.style.pointerEvents).toBe("none");
  });

  it("takes the picture away by the clock, not by an event of the animation", async () => {
    vi.useFakeTimers();
    const { rerender } = render(at("A"));
    rerender(at("B"));
    await settle();
    act(() => vi.advanceTimersByTime(180));
    expect(pictures()).toHaveLength(1);
    act(() => vi.advanceTimersByTime(TWO_FRAMES));
    expect(pictures()).toHaveLength(0);
  });

  it("holds the old screen while there is none, or one with nothing to show yet", async () => {
    vi.useFakeTimers();
    const { rerender } = render(at("A"));
    rerender(at(""));
    await settle();
    rerender(at("B", true));
    await settle();
    act(() => vi.advanceTimersByTime(100));
    expect(pictures()).toEqual(["Apress A"]);
    expect(fades()).toBe(0);
    rerender(at("B"));
    act(() => vi.advanceTimersByTime(20 + TWO_FRAMES));
    expect(fades()).toBe(1);
  });

  it("holds it for no longer than HOLD_MS", async () => {
    vi.useFakeTimers();
    const { rerender } = render(at("A"));
    rerender(at("B", true));
    await settle();
    act(() => vi.advanceTimersByTime(HOLD_MS - 20));
    expect(fades()).toBe(0);
    act(() => vi.advanceTimersByTime(40 + TWO_FRAMES));
    expect(fades()).toBe(1);
    act(() => vi.advanceTimersByTime(180));
    expect(pictures()).toHaveLength(0);
  });

  it("puts a screen left during a cross-fade under the one that still fades", async () => {
    const { rerender } = render(at("A"));
    rerender(at("B"));
    await settle();
    rerender(at("C"));
    await settle();
    expect(pictures()).toEqual(["Bpress B", "Apress A"]);
  });

  it("leaves nothing behind under reduced motion", async () => {
    vi.stubGlobal("matchMedia", () => ({
      matches: true,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const { rerender } = render(at("A"));
    rerender(at("B", true));
    await settle();
    expect(pictures()).toEqual([]);
  });
});
