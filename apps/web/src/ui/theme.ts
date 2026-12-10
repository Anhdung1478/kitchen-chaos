/** Base theme tokens, shared by the UI (as CSS variables) and the 3D scene. */
export const theme = {
  color: {
    background: "#fff4e0",
    surface: "#ffffff",
    text: "#3b2a1f",
    textMuted: "#7a6252",
    primary: "#ff7a45",
    accent: "#2bb3a3",
    success: "#4caf50",
    danger: "#e5484d",
  },
  slot: {
    coral: "#ff6f61",
    sky: "#4fb3ff",
    lime: "#9bd13d",
    sun: "#ffc93c",
  },
  radius: {
    small: "8px",
    medium: "14px",
    large: "24px",
  },
  font: {
    body: '"Segoe UI", system-ui, -apple-system, sans-serif',
    display: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
  },
} as const;

/** Converts the theme into CSS custom properties, e.g. `--color-primary`. */
export function themeToCssVariables(tokens: typeof theme): Record<string, string> {
  const variables: Record<string, string> = {};
  for (const [group, values] of Object.entries(tokens)) {
    for (const [name, value] of Object.entries(values)) {
      variables[`--${group}-${toKebabCase(name)}`] = value;
    }
  }
  return variables;
}

function toKebabCase(name: string): string {
  return name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}
