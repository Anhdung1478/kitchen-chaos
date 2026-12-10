import { describe, expect, it } from "vitest";
import { theme, themeToCssVariables } from "./theme";

describe("themeToCssVariables", () => {
  it("turns every token into a kebab-case CSS variable", () => {
    const variables = themeToCssVariables(theme);
    expect(variables["--color-primary"]).toBe(theme.color.primary);
    expect(variables["--color-text-muted"]).toBe(theme.color.textMuted);
    expect(variables["--slot-coral"]).toBe("#ff6f61");
    expect(variables["--radius-medium"]).toBe("14px");
    expect(variables["--font-display"]).toBe(theme.font.display);
  });

  it("produces one variable per token", () => {
    const tokenCount = Object.values(theme).reduce(
      (count, group) => count + Object.keys(group).length,
      0,
    );
    expect(Object.keys(themeToCssVariables(theme))).toHaveLength(tokenCount);
  });
});
