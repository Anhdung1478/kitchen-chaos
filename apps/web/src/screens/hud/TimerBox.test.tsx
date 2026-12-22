import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useLanguage } from "../../i18n/language";
import { useMatchHud } from "../../state/matchHud";
import { useToasts } from "../../state/toasts";
import { TimerBox } from "./TimerBox";

const setHud = (p: { timerSeconds: number }) => act(() => useMatchHud.getState().set(p));

describe("TimerBox", () => {
  beforeEach(() => {
    useLanguage.getState().setLang("en");
    useToasts.setState({ items: [] });
  });
  afterEach(() => useMatchHud.getState().reset());

  it("shows m:ss", () => {
    useMatchHud.getState().set({ timerSeconds: 95, phase: "playing" });
    render(<TimerBox />);
    const timer = screen.getByTestId("hud-timer");
    expect(timer).toHaveTextContent("1:35");
    expect(timer).toHaveAttribute("data-seconds", "95");
    expect(timer.className).not.toMatch(/danger/);
    setHud({ timerSeconds: 9 });
    expect(timer).toHaveTextContent("0:09");
  });

  it("turns to danger at 30 s and says so once", () => {
    useMatchHud.getState().set({ timerSeconds: 31, phase: "playing" });
    render(<TimerBox />);
    expect(useToasts.getState().items).toHaveLength(0);
    setHud({ timerSeconds: 30 });
    expect(screen.getByTestId("hud-timer").className).toMatch(/danger/);
    expect(useToasts.getState().items.map((i) => [i.variant, i.text])).toEqual([
      ["warning", "30 seconds left!"],
    ]);
    setHud({ timerSeconds: 29 });
    setHud({ timerSeconds: 28 });
    expect(useToasts.getState().items).toHaveLength(1);
  });

  it("beats once for each of the last seconds, and not before", () => {
    useMatchHud.getState().set({ timerSeconds: 32, phase: "playing" });
    render(<TimerBox />);
    const digits = () => screen.getByTestId("hud-timer").firstElementChild as HTMLElement;
    const calm = digits();
    setHud({ timerSeconds: 31 });
    expect(digits()).toBe(calm);
    expect(calm.className).toBe("");
    setHud({ timerSeconds: 30 });
    const first = digits();
    expect(first.className).toMatch(/tick/);
    setHud({ timerSeconds: 29 });
    // A CSS animation starts again only on a new element.
    expect(digits()).not.toBe(first);
  });

  it("does not shout before play starts", () => {
    useMatchHud.getState().set({ timerSeconds: 0, phase: "countdown" });
    render(<TimerBox />);
    expect(useToasts.getState().items).toHaveLength(0);
    expect(screen.getByTestId("hud-timer").className).not.toMatch(/danger/);
  });

  it("is a timer that is not read out every second", () => {
    useMatchHud.getState().set({ timerSeconds: 95, phase: "playing" });
    render(<TimerBox />);
    const timer = screen.getByRole("timer");
    expect(timer).toHaveAttribute("aria-live", "off");
    expect(timer).toHaveAccessibleName("Time 1:35");
  });
});
