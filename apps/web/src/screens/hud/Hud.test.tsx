import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useRuntimeHolder } from "../../game/matchController";
import type { GameEvent } from "../../net/protocol";
import { makeDelta } from "../../game/testing/snapshots";
import { useLanguage } from "../../i18n/language";
import { makeTestRuntime, type TestRuntime } from "../../scene/testing/testRuntime";
import { useMatchHud } from "../../state/matchHud";
import { useRoom } from "../../state/room";
import { HUD_CLUSTER, hudLayoutFor } from "../../ui/hudLayout";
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

  it("drops the older notice of a player who is back, so that it is not shown after", () => {
    render(<Hud />);
    const name = rt.runtime.start.players.find((p) => p.slot === 1)?.displayName ?? "";
    emit({ e: "playerLeft", slot: 1 });
    emit({ e: "playerBack", slot: 1 });
    expect(useToasts.getState().items.map((i) => i.text)).toEqual([`${name} is back!`]);
  });

  it("does not tell a player that they themselves are back", () => {
    render(<Hud />);
    emit({ e: "playerBack", slot: rt.runtime.mySlot });
    expect(useToasts.getState().items).toEqual([]);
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

  it("takes the burn warning away once no vessel is in the warning state any more", () => {
    vi.useFakeTimers();
    render(<Hud />);
    const stove = rt.runtime.level.stations.find((s) => s.type === "stove")?.id ?? 0;
    const pan = (burn: number) => ({
      id: 40,
      def: "pan",
      burn,
      loc: { t: "station", id: stove } as const,
    });
    const warnings = () =>
      useToasts.getState().items.filter((i) => i.text === "Something is about to burn!");
    act(() => rt.runtime.onSnapshot(makeDelta(201, { items: [pan(80)] })));
    emit({ e: "burnWarning", itemId: 40 });
    expect(warnings()).toHaveLength(1);
    act(() => rt.runtime.onSnapshot(makeDelta(202, { items: [pan(90)] })));
    expect(warnings()).toHaveLength(1);
    act(() => rt.runtime.onSnapshot(makeDelta(203, { items: [pan(0)] })));
    expect(warnings()).toHaveLength(0);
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
    expect(hint).toHaveTextContent("Grab / put down");
    expect(hint.textContent).toMatch(/E/);
    act(() => vi.advanceTimersByTime(CONTROLS_HINT_MS + 1000));
    expect(screen.queryByTestId("hud-controls")).toBeNull();
  });

  it("marks a served order's card and pops the combo", () => {
    vi.useFakeTimers();
    useMatchHud.getState().set({
      phase: "playing",
      combo: 1,
      orders: [{ id: 2, recipeId: "fried-rice", duration: 80, expiresAtTick: 9000 }],
    });
    render(<Hud />);
    // The event carries the multiplier that paid this order; the snapshot then has the next one.
    emit({ e: "orderServed", id: 2, slot: 0, base: 20, tip: 0, combo: 1, total: 20 });
    act(() => useMatchHud.getState().set({ combo: 2, score: 20, orders: [] }));
    expect(screen.getByTestId("hud-order-2")).toHaveAttribute("data-status", "served");
    expect(screen.getByTestId("hud-combo")).toHaveAttribute("data-pop", "true");
    act(() => vi.advanceTimersByTime(700));
    expect(screen.queryByTestId("hud-order-2")).toBeNull();
    expect(screen.getByTestId("hud-combo")).not.toHaveAttribute("data-pop");
  });

  it("pops the combo on every rise and not on a serve that leaves it at the top", () => {
    vi.useFakeTimers();
    useMatchHud.getState().set({ phase: "playing", combo: 3 });
    render(<Hud />);
    act(() => useMatchHud.getState().set({ combo: 4 }));
    expect(screen.getByTestId("hud-combo")).toHaveAttribute("data-pop", "true");
    act(() => vi.advanceTimersByTime(700));
    emit({ e: "orderServed", id: 2, slot: 0, base: 20, tip: 0, combo: 4, total: 80 });
    act(() => useMatchHud.getState().set({ score: 80 }));
    expect(screen.getByTestId("hud-combo")).not.toHaveAttribute("data-pop");
  });

  it("says a player left the match when the room no longer has them", () => {
    render(<Hud />);
    const [me, other] = rt.runtime.start.players;
    const name = other?.displayName ?? "";
    useRoom.setState({ room: { players: [me] } as never });
    emit({ e: "playerLeft", slot: other?.slot ?? 1 });
    expect(useToasts.getState().items.map((i) => i.text)).toContain(`${name} left the match`);
    useToasts.setState({ items: [] });
    useRoom.setState({ room: { players: rt.runtime.start.players } as never });
    emit({ e: "playerLeft", slot: other?.slot ?? 1 });
    expect(useToasts.getState().items.map((i) => i.text)).toContain(`${name} disconnected`);
    useRoom.setState({ room: null });
  });

  it("loses the combo even when the snapshot raised it without an event", () => {
    useMatchHud.getState().set({ phase: "playing", combo: 1 });
    render(<Hud />);
    act(() => useMatchHud.getState().set({ combo: 3 }));
    emit({ e: "orderExpired", id: 1, penalty: 5 });
    expect(useToasts.getState().items.map((i) => i.text)).toContain("Combo lost");
  });

  it("starts clean when the runtime changes", () => {
    vi.useFakeTimers();
    render(<Hud />);
    emit({ e: "orderExpired", id: 1, penalty: 5 });
    expect(screen.getByTestId("hud-flash")).toBeInTheDocument();
    const next = makeTestRuntime();
    act(() => useRuntimeHolder.setState({ runtime: next.runtime }));
    expect(screen.queryByTestId("hud-flash")).toBeNull();
    next.dispose();
  });

  it("hands the layout to the CSS as variables, the same numbers the camera fit uses", () => {
    render(<Hud />);
    const root = screen.getByTestId("hud");
    const layout = hudLayoutFor({ width: window.innerWidth, height: window.innerHeight });
    expect(root.dataset.size).toBe(layout.size);
    expect(root.style.getPropertyValue("--hud-scale")).toBe(String(layout.scale));
    expect(root.style.getPropertyValue("--hud-top")).toBe(`${layout.top}px`);
    expect(root.style.getPropertyValue("--hud-cluster-h")).toBe(`${HUD_CLUSTER.height}px`);
  });

  it("switches to the small layout when the window shrinks", () => {
    const { innerWidth, innerHeight } = window;
    render(<Hud />);
    act(() => {
      Object.assign(window, { innerWidth: 640, innerHeight: 360 });
      window.dispatchEvent(new Event("resize"));
    });
    expect(screen.getByTestId("hud").dataset.size).toBe("small");
    act(() => {
      Object.assign(window, { innerWidth, innerHeight });
      window.dispatchEvent(new Event("resize"));
    });
  });
});
