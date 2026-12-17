import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLanguage } from "../../i18n/language";
import { useSettings } from "../../state/settings";
import { SettingsPanel } from "./SettingsPanel";

beforeEach(() => {
  useLanguage.getState().setLang("en");
  useSettings.getState().reset();
});
afterEach(() => vi.restoreAllMocks());

describe("SettingsPanel", () => {
  it("a volume slider writes the setting as 0 to 1", async () => {
    render(<SettingsPanel inMatch={false} />);
    const slider = screen.getByRole("slider", { name: "Master volume" });
    expect(slider).toHaveAttribute("aria-valuetext", "80%");
    slider.focus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(useSettings.getState().value.audio.master).toBeCloseTo(0.75);
  });

  it("quality cards set the quality and show it with aria-pressed", async () => {
    render(<SettingsPanel inMatch={false} />);
    await userEvent.click(screen.getByTestId("settings-tab-graphics"));
    expect(screen.getByTestId("settings-quality-medium")).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByTestId("settings-quality-high"));
    expect(useSettings.getState().value.graphics.quality).toBe("high");
    expect(screen.getByTestId("settings-quality-high")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("settings-quality-medium")).toHaveAttribute("aria-pressed", "false");
  });

  it("says that edge smoothing changes from the next match, in both languages", async () => {
    render(<SettingsPanel inMatch={false} />);
    await userEvent.click(screen.getByTestId("settings-tab-graphics"));
    expect(screen.getByTestId("settings-quality-note")).toHaveTextContent(
      "Edge smoothing changes from the next match",
    );
    act(() => useLanguage.getState().setLang("vi"));
    expect(screen.getByTestId("settings-quality-note")).toHaveTextContent(
      "Làm mượt viền chỉ đổi từ trận sau",
    );
  });

  it("language cards switch the language store", async () => {
    render(<SettingsPanel inMatch={false} />);
    await userEvent.click(screen.getByTestId("settings-tab-language"));
    await userEvent.click(screen.getByTestId("settings-language-vi"));
    expect(useLanguage.getState().lang).toBe("vi");
    expect(useSettings.getState().value.language).toBe("vi");
    expect(screen.getByTestId("settings-language-vi")).toHaveAttribute("aria-pressed", "true");
  });

  it("shows the save status and Retry on error", async () => {
    const retry = vi.spyOn(useSettings.getState(), "retry").mockResolvedValue();
    render(<SettingsPanel inMatch={false} />);
    expect(screen.getByTestId("settings-save-status")).toHaveAttribute("data-status", "idle");
    useSettings.setState({ saveStatus: "saved" });
    expect(await screen.findByText("All changes saved")).toBeInTheDocument();
    useSettings.setState({ saveStatus: "error" });
    await userEvent.click(await screen.findByTestId("settings-retry"));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("settings-save-status")).toHaveAttribute("data-status", "error");
  });

  it("a failed load shows the error and Retry too", async () => {
    useSettings.setState({ loadStatus: "error" });
    render(<SettingsPanel inMatch />);
    expect(screen.getByText("Couldn't save your settings.")).toBeInTheDocument();
    expect(screen.getByTestId("settings-retry")).toBeInTheDocument();
  });
});
