import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { useLanguage } from "../i18n/language";
import { LanguageSwitch } from "./LanguageSwitch";

afterEach(() => useLanguage.getState().setLang("en"));

describe("LanguageSwitch", () => {
  it("names each button by the language's own name and marks the current one", () => {
    render(<LanguageSwitch />);
    expect(screen.getByRole("button", { name: "English" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Tiếng Việt" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(screen.getByTestId("language-switch-en")).toHaveAttribute("lang", "en");
    expect(screen.getByTestId("language-switch-vi")).toHaveAttribute("lang", "vi");
  });

  it("clicking VI sets the language to vi", async () => {
    render(<LanguageSwitch />);
    await userEvent.click(screen.getByTestId("language-switch-vi"));
    expect(useLanguage.getState().lang).toBe("vi");
    expect(screen.getByTestId("language-switch-vi")).toHaveAttribute("aria-pressed", "true");
  });
});
