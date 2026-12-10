import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { useLanguage } from "../i18n/language";
import { LanguageSwitch } from "./LanguageSwitch";

afterEach(() => useLanguage.getState().setLang("en"));

describe("LanguageSwitch", () => {
  it("marks the current language", () => {
    render(<LanguageSwitch />);
    expect(screen.getByRole("button", { name: "EN" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "VI" })).toHaveAttribute("aria-pressed", "false");
  });

  it("clicking VI sets the language to vi", async () => {
    render(<LanguageSwitch />);
    await userEvent.click(screen.getByRole("button", { name: "VI" }));
    expect(useLanguage.getState().lang).toBe("vi");
    expect(screen.getByRole("button", { name: "VI" })).toHaveAttribute("aria-pressed", "true");
  });
});
