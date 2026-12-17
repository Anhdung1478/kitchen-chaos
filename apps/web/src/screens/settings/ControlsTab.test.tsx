import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLanguage } from "../../i18n/language";
import { useMatchHud } from "../../state/matchHud";
import { DEFAULT_SETTINGS, useSettings } from "../../state/settings";
import { ControlsTab } from "./ControlsTab";

beforeEach(() => {
  useLanguage.getState().setLang("en");
  useSettings.getState().reset();
});
afterEach(() => {
  useMatchHud.getState().reset();
  vi.restoreAllMocks();
});

const press = (code: string) =>
  act(
    () =>
      void window.dispatchEvent(
        new KeyboardEvent("keydown", { code, bubbles: true, cancelable: true }),
      ),
  );
const code = (id: string) => screen.getByTestId(id).getAttribute("data-code");

describe("ControlsTab", () => {
  it("shows the bound keys with their data-code", () => {
    render(<ControlsTab />);
    expect(code("settings-bind-throw-0")).toBe("KeyQ");
    expect(code("settings-bind-moveUp-1")).toBe("ArrowUp");
    expect(code("settings-bind-interact-1")).toBeNull();
  });

  it("capture sets captureActive, a free key is assigned and capture ends", async () => {
    const update = vi.spyOn(useSettings.getState(), "update");
    render(<ControlsTab />);
    await userEvent.click(screen.getByTestId("settings-bind-throw-0"));
    expect(screen.getByText("Press a key…")).toBeInTheDocument();
    expect(useMatchHud.getState().captureActive).toBe(true);
    press("KeyR");
    expect(code("settings-bind-throw-0")).toBe("KeyR");
    expect(update).toHaveBeenCalledTimes(1);
    expect(useMatchHud.getState().captureActive).toBe(false);
    expect(useSettings.getState().value.keyBindings).toEqual({ throw: ["KeyR"] });
  });

  it("a taken key shows the conflict and Swap exchanges both keys with one update", async () => {
    const update = vi.spyOn(useSettings.getState(), "update");
    render(<ControlsTab />);
    await userEvent.click(screen.getByTestId("settings-bind-throw-0"));
    press("KeyE");
    expect(screen.getByTestId("settings-bind-conflict")).toHaveTextContent(
      'E is already used for "Interact".',
    );
    expect(update).not.toHaveBeenCalled();
    await userEvent.click(screen.getByTestId("settings-bind-swap"));
    expect(code("settings-bind-throw-0")).toBe("KeyE");
    expect(code("settings-bind-interact-0")).toBe("KeyQ");
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("a reserved key keeps capturing with a message; Escape cancels and is swallowed", async () => {
    render(<ControlsTab />);
    await userEvent.click(screen.getByTestId("settings-bind-throw-0"));
    press("F5");
    expect(screen.getByRole("alert")).toHaveTextContent("F5 can't be used.");
    expect(useMatchHud.getState().captureActive).toBe(true);
    const reaching = vi.fn();
    window.addEventListener("keydown", reaching);
    const event = new KeyboardEvent("keydown", { code: "Escape", bubbles: true, cancelable: true });
    act(() => void window.dispatchEvent(event));
    window.removeEventListener("keydown", reaching);
    expect(reaching).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(true);
    expect(useMatchHud.getState().captureActive).toBe(false);
    expect(code("settings-bind-throw-0")).toBe("KeyQ");
  });

  it("takes no keys while not capturing", () => {
    render(<ControlsTab />);
    const event = new KeyboardEvent("keydown", { code: "KeyR", bubbles: true, cancelable: true });
    act(() => void window.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(false);
  });

  it("removes an alternative key and resets to the defaults", async () => {
    render(<ControlsTab />);
    await userEvent.click(screen.getByTestId("settings-bind-clear-moveUp"));
    expect(screen.getByTestId("settings-bind-moveUp-1")).toHaveAttribute("data-state", "empty");
    expect(useSettings.getState().value.keyBindings).toEqual({ moveUp: ["KeyW"] });
    await userEvent.click(screen.getByTestId("settings-bind-reset"));
    expect(useSettings.getState().value.keyBindings).toEqual(DEFAULT_SETTINGS.keyBindings);
    expect(code("settings-bind-moveUp-1")).toBe("ArrowUp");
  });

  it("clears captureActive when it unmounts mid-capture", async () => {
    const { unmount } = render(<ControlsTab />);
    await userEvent.click(screen.getByTestId("settings-bind-throw-0"));
    unmount();
    expect(useMatchHud.getState().captureActive).toBe(false);
  });
});
