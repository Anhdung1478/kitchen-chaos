import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = (rel: string) => readFileSync(join(import.meta.dirname, rel), "utf8");

/** The body of the first `@media <query> { ... }` block whose query is exactly `query`. */
function media(source: string, query: string): string {
  const start = source.indexOf(`@media ${query} {`);
  if (start < 0) return "";
  const open = source.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth += 1;
    if (source[i] === "}" && --depth === 0) return source.slice(open + 1, i);
  }
  return "";
}

describe("the lobby's buttons", () => {
  it("stay at the bottom of every window: only the columns above them may scroll", () => {
    const screen = readFileSync(join(import.meta.dirname, "lobby/LobbyScreen.tsx"), "utf8");
    expect(screen).toMatch(/<ScreenFrame[\s\S]*?\bfill\b/);
    const sheet = css("lobby/LobbyScreen.module.css");
    expect(sheet).toMatch(/\.screen\s*\{[^}]*grid-template-rows:\s*minmax\(0, 1fr\) auto/);
    expect(media(sheet, "(max-width: 1023px), (max-height: 575px)")).toMatch(
      /\.columns\s*\{[^}]*overflow-y:\s*auto/,
    );
  });
});

describe("the lobby's button row at 1024 px wide", () => {
  it("lets the line beside the buttons give way, so the long Vietnamese labels stay on one row", () => {
    // At 1024 px the three buttons leave about 200 px; a wider basis wraps Start to a second row.
    const sheet = css("lobby/LobbyScreen.module.css");
    expect(sheet).toMatch(/\.hint\s*\{[^}]*flex:\s*1 1 8rem/);
    expect(sheet).toMatch(/\.actions \.error\s*\{[^}]*flex:\s*1 1 8rem/);
  });
});

describe("settings in a window 480 px tall or less", () => {
  it("gives the empty foot's room to the open tab", () => {
    const rules = media(css("settings/SettingsPanel.module.css"), "(max-height: 480px)");
    expect(rules).toMatch(/\.foot\s*\{[^}]*min-height:\s*0/);
  });
});

describe("menu-level screens in a window 800 px tall or less (1280x720: no page scrollbar)", () => {
  it("the menu and the sign-in screens are drawn once, in rem, so that no rule reflows them", () => {
    for (const rel of ["menu/MainMenuScreen.module.css", "auth/AuthLayout.module.css"]) {
      expect(css(rel)).not.toMatch(/position:\s*absolute/);
      expect(css(rel)).not.toMatch(/@media \(max-height: 800px\)/);
    }
    // The root size follows the window (global.css). In a window of the shape the screens are drawn
    // for, the column begins 3.6rem from the top; the logo is whole in a small one too.
    expect(css("auth/AuthLayout.module.css")).toMatch(
      /--column-top:\s*max\(3\.6rem, 50vh - 21rem\)/,
    );
    expect(media(css("auth/AuthLayout.module.css"), "(max-height: 575px)")).toMatch(/--logo:/);
    // 1024x576: the smallest words stop shrinking (tokens.css), and register is 9 px too high with
    // the column at 3.6rem. The browser's word on it is in tests/e2e/auth.spec.ts.
    const top = /--column-top:\s*([\d.]+)rem/.exec(
      media(css("auth/AuthLayout.module.css"), "(max-height: 719px)"),
    )?.[1];
    expect(Number(top)).toBeLessThanOrEqual(2.8);
    // Placed from the top: a plate that grows (password reset) moves nothing above it.
    expect(css("auth/AuthLayout.module.css")).not.toMatch(/\.page\s*\{[^}]*justify-content/);
  });

  it("the settings screen pins the frame to the page and scrolls the open tab inside the panel", async () => {
    const screen = readFileSync(join(import.meta.dirname, "settings/SettingsScreen.tsx"), "utf8");
    expect(screen).toMatch(/<ScreenFrame[\s\S]*?\bfill\b[\s\S]*?<Panel/);
    const sheet = css("settings/SettingsPanel.module.css");
    expect(sheet).toMatch(/\.tabs \[role="tabpanel"\]\s*\{[^}]*overflow-y:\s*auto/);
    // The panel takes all of the page under the title, so it is as high on every tab.
    expect(sheet).toMatch(/\.screenPanel\s*\{[^}]*flex:\s*1 1 auto/);
  });

  it("the Controls tab's message slot takes no room while it is empty (the live region stays mounted)", () => {
    const sheet = css("settings/SettingsPanel.module.css");
    expect(/\.captureNote\s*\{([^}]*)\}/.exec(sheet)?.[1]).not.toMatch(/min-height|margin|padding/);
    // Only a capture makes it a strip, and no gap stands where there is none.
    const tab = readFileSync(join(import.meta.dirname, "settings/ControlsTab.tsx"), "utf8");
    expect(tab).toMatch(/capturing && styles\.ask/);
    expect(/\.controls\s*\{([^}]*)\}/.exec(sheet)?.[1]).not.toMatch(/gap/);
  });

  it("the dialog of a match has one height, and its foot stands outside what scrolls", () => {
    const overlay = readFileSync(join(import.meta.dirname, "settings/SettingsOverlay.tsx"), "utf8");
    expect(overlay).toMatch(/\bfill\s+testId="settings-overlay"/);
    const modal = css("../ui/Modal.module.css");
    expect(modal).toMatch(/\.fill\s*\{[^}]*height:\s*min\(100%, 36rem\)/);
    expect(modal).toMatch(/\.fill \.body > :last-child\s*\{[^}]*flex:\s*1/);
    expect(css("settings/SettingsPanel.module.css")).toMatch(/\.foot\s*\{[^}]*flex:\s*none/);
  });

  it("Profile and Match history pin the frame to the page and scroll their content inside it", () => {
    for (const rel of ["profile/ProfileScreen.tsx", "history/HistoryScreen.tsx"]) {
      expect(readFileSync(join(import.meta.dirname, rel), "utf8")).toMatch(
        /<ScreenFrame[\s\S]*?\bfill\b/,
      );
    }
    expect(css("profile/ProfileScreen.module.css")).toMatch(/\.scroll\s*\{[^}]*overflow-y:\s*auto/);
    expect(css("history/HistoryScreen.module.css")).toMatch(/\.scroll\s*\{[^}]*overflow-y:\s*auto/);
  });
});
