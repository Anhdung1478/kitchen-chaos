import { afterEach, describe, expect, it, vi } from "vitest";
import { en } from "../i18n/en";
import { vi as viCatalogue } from "../i18n/vi";
import { keyLabel, loadLayoutMap } from "./keyLabels";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("keyLabel", () => {
  it.each([
    ["KeyA", "A"],
    ["KeyZ", "Z"],
    ["Digit1", "1"],
    ["Numpad1", "Num 1"],
    ["ArrowUp", "↑"],
    ["ArrowDown", "↓"],
    ["ArrowLeft", "←"],
    ["ArrowRight", "→"],
    ["ShiftLeft", "Shift"],
    ["ShiftRight", "Shift"],
    ["ControlLeft", "Ctrl"],
    ["ControlRight", "Ctrl"],
    ["AltLeft", "Alt"],
    ["AltRight", "Alt"],
    ["Enter", "Enter"],
    ["Backspace", "Backspace"],
    ["Escape", "Esc"],
    ["Semicolon", ";"],
    ["Quote", "'"],
    ["Comma", ","],
    ["Period", "."],
    ["Slash", "/"],
    ["Backquote", "`"],
    ["BracketLeft", "["],
    ["BracketRight", "]"],
    ["Minus", "-"],
    ["Equal", "="],
    ["Backslash", "\\"],
  ])("labels %s as %s", (code, label) => {
    expect(keyLabel(code, "Space")).toBe(label);
  });

  it("uses the given word for Space in both languages", () => {
    expect(keyLabel("Space", en.keys.space)).toBe("Space");
    expect(keyLabel("Space", viCatalogue.keys.space)).toBe("Phím cách");
  });

  it("shows any other code as is, and never an empty label", () => {
    expect(keyLabel("NumpadAdd", "Space")).toBe("NumpadAdd");
    expect(keyLabel("F13", "Space")).toBe("F13");
    expect(keyLabel("", "Space")).toBe("?");
  });

  it("lets a layout map name letters, digits and punctuation", () => {
    const layout = new Map([
      ["KeyQ", "a"],
      ["Digit2", "é"],
      ["Semicolon", "m"],
      ["Space", " "],
      ["ArrowUp", "x"],
      ["KeyW", ""],
    ]);
    expect(keyLabel("KeyQ", "Space", layout)).toBe("A");
    expect(keyLabel("Digit2", "Space", layout)).toBe("É");
    expect(keyLabel("Semicolon", "Space", layout)).toBe("M");
    expect(keyLabel("Space", "Space", layout)).toBe("Space");
    expect(keyLabel("ArrowUp", "Space", layout)).toBe("↑");
    expect(keyLabel("KeyW", "Space", layout)).toBe("W");
    expect(keyLabel("KeyE", "Space", layout)).toBe("E");
    expect(keyLabel("KeyE", "Space", null)).toBe("E");
  });
});

describe("loadLayoutMap", () => {
  it("returns null without the Keyboard API", async () => {
    vi.stubGlobal("navigator", {});
    await expect(loadLayoutMap()).resolves.toBeNull();
  });

  it("returns null when the API refuses", async () => {
    vi.stubGlobal("navigator", {
      keyboard: { getLayoutMap: () => Promise.reject(new Error("SecurityError")) },
    });
    await expect(loadLayoutMap()).resolves.toBeNull();
  });

  it("returns the layout as a map", async () => {
    vi.stubGlobal("navigator", {
      keyboard: { getLayoutMap: () => Promise.resolve(new Map([["KeyQ", "a"]])) },
    });
    const map = await loadLayoutMap();
    expect(map?.get("KeyQ")).toBe("a");
    expect(keyLabel("KeyQ", "Space", map)).toBe("A");
  });
});
