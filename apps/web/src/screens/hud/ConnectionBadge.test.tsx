import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useLanguage } from "../../i18n/language";
import { useMatchHud } from "../../state/matchHud";
import { ConnectionBadge } from "./ConnectionBadge";

describe("ConnectionBadge", () => {
  beforeEach(() => useLanguage.getState().setLang("en"));
  afterEach(() => useMatchHud.getState().reset());

  it("is good by default: online, with the wifi icon", () => {
    render(<ConnectionBadge />);
    const badge = screen.getByTestId("hud-connection");
    expect(badge).toHaveAttribute("data-status", "good");
    expect(badge).toHaveTextContent("Online");
    expect(badge.querySelector('[data-icon="wifi"]')).not.toBeNull();
  });

  it("shows Laggy for lagging", () => {
    useMatchHud.getState().set({ connection: "lagging" });
    render(<ConnectionBadge />);
    const badge = screen.getByTestId("hud-connection");
    expect(badge).toHaveAttribute("data-status", "lagging");
    expect(badge).toHaveTextContent("Laggy");
  });

  it("shows Offline with the wifi-off icon when lost, in Vietnamese too", () => {
    useMatchHud.getState().set({ connection: "lost" });
    render(<ConnectionBadge />);
    const badge = screen.getByTestId("hud-connection");
    expect(badge).toHaveAttribute("data-status", "lost");
    expect(badge.querySelector('[data-icon="wifiOff"]')).not.toBeNull();
    act(() => useLanguage.getState().setLang("vi"));
    expect(badge).toHaveTextContent("Mất kết nối");
  });

  it("shows the word only while the link is not stable, and always says it", () => {
    render(<ConnectionBadge />);
    expect(screen.getByText("Online")).toHaveClass("kc-visually-hidden");
    act(() => useMatchHud.getState().set({ connection: "lagging" }));
    expect(screen.getByText("Laggy")).not.toHaveClass("kc-visually-hidden");
  });

  it("announces a change politely", () => {
    render(<ConnectionBadge />);
    expect(screen.getByTestId("hud-connection")).toHaveAttribute("aria-live", "polite");
  });
});
