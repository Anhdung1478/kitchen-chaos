import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useRuntimeHolder } from "../../game/matchController";
import { useLanguage } from "../../i18n/language";
import { makeTestRuntime, type TestRuntime } from "../../scene/testing/testRuntime";
import { useRoom } from "../../state/room";
import { RECONNECT_SLOW_MS, ReconnectingOverlay } from "./ReconnectingOverlay";

let rt: TestRuntime | null = null;

function withRuntime(): void {
  rt = makeTestRuntime();
  const runtime = rt.runtime;
  act(() => useRuntimeHolder.setState({ runtime }));
}

describe("ReconnectingOverlay", () => {
  beforeEach(() => {
    useLanguage.getState().setLang("en");
    useRoom.getState().setStatus("connected");
  });
  afterEach(() => {
    vi.useRealTimers();
    useRuntimeHolder.setState({ runtime: null });
    useRoom.getState().setStatus("idle");
    rt?.dispose();
    rt = null;
  });

  it("waits 15 s before the slow hint", () => {
    expect(RECONNECT_SLOW_MS).toBe(15_000);
  });

  it("shows Reconnecting… while reconnecting, adds the slow hint after 15 s, closes when connected", () => {
    vi.useFakeTimers();
    withRuntime();
    render(<ReconnectingOverlay />);
    expect(screen.queryByTestId("reconnecting-overlay")).toBeNull();

    act(() => useRoom.getState().setStatus("reconnecting"));
    const dialog = screen.getByTestId("reconnecting-overlay");
    expect(dialog).toHaveAttribute("role", "dialog");
    expect(dialog).toHaveTextContent("Reconnecting…");
    expect(dialog).toHaveTextContent("Hang tight, your chef is waiting for you.");
    expect(screen.queryByRole("button")).toBeNull();
    expect(dialog).not.toHaveTextContent("Still trying");

    act(() => vi.advanceTimersByTime(14_999));
    expect(dialog).not.toHaveTextContent("Still trying");
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByTestId("reconnecting-overlay")).toHaveTextContent(
      "Still trying. Check your internet connection.",
    );

    act(() => useRoom.getState().setStatus("connected"));
    expect(screen.queryByTestId("reconnecting-overlay")).toBeNull();
  });

  it("starts the 15 s over after a new drop", () => {
    vi.useFakeTimers();
    withRuntime();
    render(<ReconnectingOverlay />);
    act(() => useRoom.getState().setStatus("reconnecting"));
    act(() => vi.advanceTimersByTime(15_000));
    act(() => useRoom.getState().setStatus("connected"));
    act(() => useRoom.getState().setStatus("reconnecting"));
    expect(screen.getByTestId("reconnecting-overlay")).not.toHaveTextContent("Still trying");
  });

  it("stays hidden without a runtime", () => {
    render(<ReconnectingOverlay />);
    act(() => useRoom.getState().setStatus("reconnecting"));
    expect(screen.queryByTestId("reconnecting-overlay")).toBeNull();
  });

  it("shows the connection-lost message with a Reload action when offline", async () => {
    withRuntime();
    const reload = vi.fn();
    render(<ReconnectingOverlay reload={reload} />);
    act(() => useRoom.getState().setStatus("offline"));
    const dialog = screen.getByTestId("reconnecting-overlay");
    expect(dialog).toHaveTextContent("Connection lost. Reload the page to continue.");
    expect(dialog).not.toHaveTextContent("Reconnecting…");
    await userEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it.each(["{Enter}", " "])(
    "lets %s press Reload once, even when the game blocks that key's default",
    async (key) => {
      withRuntime();
      const reload = vi.fn();
      // The input sampler prevents the default of bound game keys on window (Space, Enter…).
      const block = (e: KeyboardEvent) => e.preventDefault();
      window.addEventListener("keydown", block);
      window.addEventListener("keyup", block);
      try {
        render(<ReconnectingOverlay reload={reload} />);
        act(() => useRoom.getState().setStatus("offline"));
        screen.getByRole("button", { name: "Reload" }).focus();
        await userEvent.keyboard(key);
        expect(reload).toHaveBeenCalledTimes(1);
      } finally {
        window.removeEventListener("keydown", block);
        window.removeEventListener("keyup", block);
      }
    },
  );

  it.each(["{Enter}", " "])("presses Reload once with %s when nothing blocks it", async (key) => {
    withRuntime();
    const reload = vi.fn();
    render(<ReconnectingOverlay reload={reload} />);
    act(() => useRoom.getState().setStatus("offline"));
    screen.getByRole("button", { name: "Reload" }).focus();
    await userEvent.keyboard(key);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("speaks Vietnamese", () => {
    withRuntime();
    useLanguage.getState().setLang("vi");
    render(<ReconnectingOverlay />);
    act(() => useRoom.getState().setStatus("reconnecting"));
    expect(screen.getByTestId("reconnecting-overlay")).toHaveTextContent("Đang kết nối lại…");
  });
});
