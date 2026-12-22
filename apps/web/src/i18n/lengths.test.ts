import { describe, expect, it } from "vitest";
import { en } from "./en";
import { vi } from "./vi";

const MAX = 24;
const SAMPLE = "abcdefghij"; // a 10-character value for every {parameter}

function leaves(node: unknown, prefix = ""): [string, string][] {
  if (typeof node === "string") return [[prefix, node]];
  if (typeof node !== "object" || node === null) return [];
  return Object.entries(node).flatMap(([k, v]) => leaves(v, prefix ? `${prefix}.${k}` : k));
}

/** Button, tab, badge and prompt strings: exact keys, or a prefix ending in ".*". */
const SHORT = [
  "common.ok",
  "common.cancel",
  "common.back",
  "common.close",
  "common.save",
  "common.retry",
  "common.copy",
  "common.copied",
  "auth.login.forgot",
  "auth.forgot.submit",
  "auth.reset.submit",
  "auth.reset.resend",
  "auth.reset.changeEmail",
  "menu.play",
  "menu.createRoom",
  "menu.joinRoom",
  "menu.join",
  "menu.profile",
  "menu.history",
  "menu.howToPlay",
  "menu.settings",
  "menu.logout",
  "lobby.setReady",
  "lobby.setNotReady",
  "lobby.start",
  "lobby.leave",
  "results.playAgain",
  "results.backToLobby",
  "results.leaveRoom",
  "settings.tab.*",
  "settings.bindings.swap",
  "settings.bindings.clear",
  "settings.bindings.reset",
  "prompt.*",
  "hud.connection.*",
  "lobby.host",
  "lobby.ready",
  "lobby.notReady",
  "history.pb",
  "history.loadMore",
  "profile.seeAll",
];

function selected(catalogue: unknown): [string, string][] {
  const all = leaves(catalogue);
  return SHORT.flatMap((pattern) => {
    const found = pattern.endsWith(".*")
      ? all.filter(([key]) => key.startsWith(pattern.slice(0, -1)))
      : all.filter(([key]) => key === pattern);
    // A listed key that does not exist is a typo in this list (or a removed string).
    expect(found.length, pattern).toBeGreaterThan(0);
    return found;
  });
}

describe("short strings fit their buttons", () => {
  for (const [lang, catalogue] of [
    ["en", en],
    ["vi", vi],
  ] as const) {
    it(`keeps every button, tab, badge and prompt string in ${lang} at ${MAX} characters or fewer`, () => {
      const tooLong = selected(catalogue)
        .map(([key, text]) => [key, text.replace(/\{\w+\}/g, SAMPLE)] as const)
        .filter(([, text]) => [...text].length > MAX)
        .map(([key, text]) => `${lang}.${key} (${[...text].length}): ${text}`);
      expect(tooLong).toEqual([]);
    });
  }
});
