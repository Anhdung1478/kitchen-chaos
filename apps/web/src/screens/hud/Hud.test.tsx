import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useRuntimeHolder } from "../../game/matchController";
import type { GameEvent } from "../../net/protocol";
import { useLanguage } from "../../i18n/language";
import { makeTestRuntime, type TestRuntime } from "../../scene/testing/testRuntime";
import { useMatchHud } from "../../state/matchHud";
import { useToasts } from "../../state/toasts";
import { Hud } from "./Hud";
import { CONTROLS_HINT_MS } from "./ControlsHint";

let rt: TestRuntime;

/** Hands events to the runtime's listeners the way a match:events message would. */
function emit(...events: GameEvent[]) {
  act(() => rt.runtime.onEvents(events));
}

describe("Hud", () => {
  beforeEach(() => {
    useLanguage.getState().setLang("en");
    useToasts.setState({ items: [] });
    rt = makeTestRuntime();
    useRuntimeHolder.setState({ runtime: rt.runtime });
  });
  afterEach(() => {
    vi.useRealTimers();
    useRuntimeHolder.setState({ runtime: null });
    useMatchHud.getState().reset();
    rt.dispose();
  });

  it("shows every part of the HUD", () => {
    useMatchHud.getState().set({ phase: "playing", timerSeconds: 120, score: 10 });
    render(<Hud />);
    for (const id of ["hud-orders", "hud-timer", "hud-score", "hud-connection", "hud-settings"]) {
      expect(screen.getByTestId(id)).toBeInTheDocument();
    }
  });

  it("never takes the pointer away from the game", () => {
    render(<Hud />);
    expect(screen.getByTestId("hud")).toHaveStyle({ pointerEvents: "none" });
  });

  it("opens the settings overlay from the gear and gives the focus back", async () => {
    render(<Hud />);
    const gear = screen.getByTestId("hud-settings");
    await userEvent.click(gear);
    expect(useMatchHud.getState().overlayOpen).toBe(true);
    expect(gear).not.toHaveFocus();
  });

  it("flashes and warns of a lost combo when an order runs out", () => {
    useMatchHud.getState().set({ phase: "playing", combo: 3 });
    render(<Hud />);
    expect(screen.queryByTestId("hud-flash")).toBeNull();
    emit({ e: "orderExpired", id: 1, penalty: 5 });
    expect(screen.getByTestId("hud-flash")).toBeInTheDocument();
    expect(useToasts.getState().items.map((i) => i.text)).toContain("Combo lost");
  });

  it("names a player who left in a toast", () => {
    render(<Hud />);
    const name = rt.runtime.start.players.find((p) => p.slot === 1)?.displayName ?? "";
    emit({ e: "playerLeft", slot: 1 });
    expect(useToasts.getState().items.map((i) => i.text)).toContain(`${name} disconnected`);
  });

  it("warns of fire at most once every 5 seconds", () => {
    vi.useFakeTimers();
    render(<Hud />);
    emit({ e: "fireStart", stationId: 1 });
    emit({ e: "fireStart", stationId: 2 });
    expect(useToasts.getState().items.filter((i) => i.text === "Fire!")).toHaveLength(1);
    act(() => vi.advanceTimersByTime(5000));
    emit({ e: "fireStart", stationId: 3 });
    expect(useToasts.getState().items.filter((i) => i.text === "Fire!")).toHaveLength(2);
  });

  it("stops listening and clears its timers when unmounted", () => {
    vi.useFakeTimers();
    const { unmount } = render(<Hud />);
    emit({ e: "orderExpired", id: 1, penalty: 1 });
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    emit({ e: "fireStart", stationId: 1 });
    expect(useToasts.getState().items.some((i) => i.text === "Fire!")).toBe(false);
  });

  it("shows the controls hint when play starts and takes it away after 20 s", () => {
    vi.useFakeTimers();
    useMatchHud.getState().set({ phase: "countdown" });
    render(<Hud />);
    expect(screen.queryByTestId("hud-controls")).toBeNull();
    act(() => useMatchHud.getState().set({ phase: "playing" }));
    const hint = screen.getByTestId("hud-controls");
    expect(hint).toHaveTextContent("Grab / drop");
    expect(hint.textContent).toMatch(/E/);
    act(() => vi.advanceTimersByTime(CONTROLS_HINT_MS + 1000));
    expect(screen.queryByTestId("hud-controls")).toBeNull();
  });
});
