import { act, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useLanguage } from "../../i18n/language";
import { useMatchHud } from "../../state/matchHud";
import { CountdownOverlay } from "./CountdownOverlay";

describe("CountdownOverlay", () => {
  beforeEach(() => {
    useLanguage.getState().setLang("en");
    useMatchHud.getState().reset();
  });
  afterEach(() => {
    useMatchHud.getState().reset();
  });

  it("renders nothing without a countdown", () => {
    render(<CountdownOverlay />);
    expect(screen.queryByTestId("hud-countdown")).toBeNull();
  });

  it("shows 3, 2, 1 as digits with data-n", () => {
    render(<CountdownOverlay />);
    for (const n of [3, 2, 1] as const) {
      act(() => useMatchHud.getState().set({ countdown: n }));
      const el = screen.getByTestId("hud-countdown");
      expect(el).toHaveAttribute("data-n", String(n));
      expect(el).toHaveTextContent(String(n));
    }
  });

  it("shows COOK! for 0 in English and NẤU! in Vietnamese", () => {
    act(() => useMatchHud.getState().set({ countdown: 0 }));
    render(<CountdownOverlay />);
    const el = screen.getByTestId("hud-countdown");
    expect(el).toHaveAttribute("data-n", "0");
    expect(el).toHaveTextContent("COOK!");
    act(() => useLanguage.getState().setLang("vi"));
    expect(screen.getByTestId("hud-countdown")).toHaveTextContent("NẤU!");
  });

  it("is painted over the labels of the kitchen", () => {
    const css = readFileSync(join(import.meta.dirname, "CountdownOverlay.module.css"), "utf8");
    expect(/\.root\s*\{([^}]*)\}/.exec(css)?.[1]).toMatch(
      /z-index:\s*calc\(var\(--kc-z-world-labels\) \+ 1\)/,
    );
  });

  it("goes away when the countdown is cleared", () => {
    act(() => useMatchHud.getState().set({ countdown: 1 }));
    render(<CountdownOverlay />);
    act(() => useMatchHud.getState().set({ countdown: null }));
    expect(screen.queryByTestId("hud-countdown")).toBeNull();
  });
});
