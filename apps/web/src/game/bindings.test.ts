import { describe, expect, it } from "vitest";
import { en } from "../i18n/en";
import { vi } from "../i18n/vi";
import { DEFAULT_SETTINGS, KEY_ACTIONS, SettingsDtoSchema } from "../net/protocol";
import {
  actionsForCode,
  assignKey,
  BINDING_ACTIONS,
  clearSecondary,
  DEFAULT_BINDINGS,
  findConflict,
  isReservedCode,
  resolveBindings,
  toStored,
  type ResolvedBindings,
  type StoredKeyBindings,
} from "./bindings";

/** True when the stored bindings pass the shared settings schema. */
function storable(stored: StoredKeyBindings): boolean {
  return SettingsDtoSchema.safeParse({ ...DEFAULT_SETTINGS, keyBindings: stored }).success;
}

/** Every code bound in `b`, in table order. */
function allCodes(b: ResolvedBindings): string[] {
  return BINDING_ACTIONS.flatMap((a) => b[a].filter((c): c is string => c !== null));
}

function expectUnique(b: ResolvedBindings): void {
  const codes = allCodes(b);
  expect(new Set(codes).size).toBe(codes.length);
}

function assigned(
  b: ResolvedBindings,
  ...args: [
    action: (typeof BINDING_ACTIONS)[number],
    index: 0 | 1,
    code: string,
    mode: "reject" | "swap",
  ]
): ResolvedBindings {
  const r = assignKey(b, ...args);
  if (!r.ok) throw new Error(`assignKey failed: ${r.reason}`);
  return r.bindings;
}

describe("defaults", () => {
  it("uses the shared action list in table order", () => {
    expect(BINDING_ACTIONS).toBe(KEY_ACTIONS);
    expect(Object.keys(DEFAULT_BINDINGS)).toEqual([...KEY_ACTIONS]);
  });

  it("has a label for every action in both catalogues", () => {
    expect(Object.keys(en.bindings).sort()).toEqual([...BINDING_ACTIONS].sort());
    expect(Object.keys(vi.bindings).sort()).toEqual([...BINDING_ACTIONS].sort());
  });

  it("is frozen deeply", () => {
    expect(Object.isFrozen(DEFAULT_BINDINGS)).toBe(true);
    for (const a of BINDING_ACTIONS) expect(Object.isFrozen(DEFAULT_BINDINGS[a])).toBe(true);
  });

  it("binds the keys of game-design.md §2", () => {
    expect(DEFAULT_BINDINGS).toEqual({
      moveUp: ["KeyW", "ArrowUp"],
      moveDown: ["KeyS", "ArrowDown"],
      moveLeft: ["KeyA", "ArrowLeft"],
      moveRight: ["KeyD", "ArrowRight"],
      interact: ["KeyE", null],
      prepare: ["Space", null],
      dash: ["ShiftLeft", "ShiftRight"],
      throw: ["KeyQ", null],
      settings: ["Escape", null],
    });
    expectUnique(DEFAULT_BINDINGS);
  });
});

describe("isReservedCode", () => {
  it("reserves browser and system keys", () => {
    for (const code of [
      "Tab",
      "Escape",
      "F1",
      "F5",
      "F11",
      "F12",
      "ControlLeft",
      "ControlRight",
      "AltLeft",
      "AltRight",
      "MetaLeft",
      "MetaRight",
      "OSLeft",
      "OSRight",
      "ContextMenu",
      "PrintScreen",
      "CapsLock",
      "NumLock",
      "ScrollLock",
    ]) {
      expect(isReservedCode(code), code).toBe(true);
    }
  });

  it("reserves codes the settings schema cannot store", () => {
    expect(isReservedCode("")).toBe(true);
    expect(isReservedCode("Key-A")).toBe(true);
    expect(isReservedCode("K".repeat(33))).toBe(true);
  });

  it("allows ordinary keys", () => {
    for (const code of ["KeyA", "Digit1", "Space", "ShiftLeft", "ShiftRight", "F13", "Numpad5"]) {
      expect(isReservedCode(code), code).toBe(false);
    }
  });
});

describe("resolveBindings", () => {
  it("returns the defaults for missing or malformed input", () => {
    for (const stored of [undefined, null, 3, "x", [], {}]) {
      expect(resolveBindings(stored)).toEqual(DEFAULT_BINDINGS);
    }
  });

  it("keeps valid entries and ignores bad ones", () => {
    const b = resolveBindings({ moveUp: ["KeyI"], dash: "oops", throw: ["Tab"] });
    expect(b.moveUp).toEqual(["KeyI", null]);
    expect(b.dash).toEqual(DEFAULT_BINDINGS.dash);
    expect(b.throw).toEqual(DEFAULT_BINDINGS.throw);
  });

  it("ignores unknown actions, wrong lengths, non-strings and duplicates inside an entry", () => {
    const b = resolveBindings({
      jump: ["KeyJ"],
      moveUp: [],
      moveDown: ["KeyI", "KeyK", "KeyL"],
      moveLeft: [5],
      moveRight: ["KeyL", "KeyL"],
      interact: ["Key A"],
    });
    expect(b).toEqual(DEFAULT_BINDINGS);
  });

  it("allows Escape only as the settings primary", () => {
    expect(resolveBindings({ settings: ["KeyP", "Escape"] }).settings).toEqual(["Escape", null]);
    expect(resolveBindings({ interact: ["Escape"] }).interact).toEqual(["KeyE", null]);
    expect(resolveBindings({ settings: ["Escape", "KeyP"] }).settings).toEqual(["Escape", "KeyP"]);
    expect(resolveBindings({ settings: ["KeyP"] }).settings).toEqual(["KeyP", null]);
  });

  it("drops an entry whose code an earlier action already uses", () => {
    const b = resolveBindings({ moveUp: ["KeyI"], interact: ["KeyI"] });
    expect(b.moveUp).toEqual(["KeyI", null]);
    expect(b.interact).toEqual(["KeyE", null]);
  });

  it("never binds one code twice, even when an entry takes a default another action keeps", () => {
    // interact keeps its default KeyE, so moveUp cannot take it.
    expect(resolveBindings({ moveUp: ["KeyE"] })).toEqual(DEFAULT_BINDINGS);
    // A valid swap (both stored) is kept.
    const swapped = resolveBindings({ moveUp: ["KeyE", "ArrowUp"], interact: ["KeyW"] });
    expect(swapped.moveUp).toEqual(["KeyE", "ArrowUp"]);
    expect(swapped.interact).toEqual(["KeyW", null]);
    // interact's entry is bad, so it falls back to KeyE, which then pushes moveUp back too.
    const b = resolveBindings({ moveUp: ["KeyE"], interact: ["Tab"] });
    expect(b).toEqual(DEFAULT_BINDINGS);
    expectUnique(b);
  });
});

describe("resolveBindings cascades and fuzz", () => {
  it("resolves a three-way cascade back to the defaults", () => {
    // throw's entry is bad, so throw keeps KeyQ; that pushes interact (KeyQ) back to KeyE,
    // which in turn pushes moveUp (KeyE) back to KeyW.
    const b = resolveBindings({ moveUp: ["KeyE"], interact: ["KeyQ"], throw: ["Tab"] });
    expect(b).toEqual(DEFAULT_BINDINGS);
    // Without the bad entry the same rotation is a valid set and is kept.
    const rotated = resolveBindings({ moveUp: ["KeyE"], interact: ["KeyQ"], throw: ["KeyW"] });
    expect(rotated.moveUp).toEqual(["KeyE", null]);
    expect(rotated.interact).toEqual(["KeyQ", null]);
    expect(rotated.throw).toEqual(["KeyW", null]);
  });

  it("always ends with a complete, unique, storable set for random stored data", () => {
    let seed = 12345;
    const next = (n: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    const pool: unknown[] = [
      "KeyW",
      "KeyE",
      "KeyQ",
      "ArrowUp",
      "Space",
      "ShiftLeft",
      "Escape",
      "Tab",
      "F5",
      "KeyJ",
      "KeyK",
      "",
      "Key A",
      5,
      null,
    ];
    const keys = [...BINDING_ACTIONS, "jump", "__proto__"];
    for (let i = 0; i < 2000; i++) {
      const stored: Record<string, unknown> = {};
      for (const k of keys) {
        if (next(3) !== 0) continue;
        const shape = next(6);
        stored[k] =
          shape === 0
            ? pool[next(pool.length)]
            : Array.from({ length: shape - 1 }, () => pool[next(pool.length)]);
      }
      const b = resolveBindings(stored);
      for (const a of BINDING_ACTIONS) expect(typeof b[a][0]).toBe("string");
      expectUnique(b);
      expect(storable(toStored(b))).toBe(true);
      expect(resolveBindings(toStored(b))).toEqual(b);
    }
  });
});

describe("toStored", () => {
  it("writes nothing for the defaults", () => {
    expect(toStored(DEFAULT_BINDINGS)).toEqual({});
  });

  it("writes only the changed actions, with one or two codes", () => {
    const b = assigned(
      assigned(DEFAULT_BINDINGS, "interact", 1, "KeyF", "reject"),
      "moveUp",
      0,
      "KeyI",
      "reject",
    );
    const stored = toStored(b);
    expect(stored).toEqual({ moveUp: ["KeyI", "ArrowUp"], interact: ["KeyE", "KeyF"] });
    expect(storable(stored)).toBe(true);
    expect(toStored(resolveBindings(toStored(b)))).toEqual(stored);
  });

  it("round-trips through the settings schema after a swap", () => {
    const b = assigned(DEFAULT_BINDINGS, "throw", 0, "KeyE", "swap");
    const stored = toStored(b);
    expect(storable(stored)).toBe(true);
    expect(resolveBindings(stored)).toEqual(b);
  });
});

describe("findConflict", () => {
  it("finds the slot that holds a code", () => {
    expect(findConflict(DEFAULT_BINDINGS, "KeyE")).toEqual({ action: "interact", index: 0 });
    expect(findConflict(DEFAULT_BINDINGS, "ArrowLeft")).toEqual({ action: "moveLeft", index: 1 });
    expect(findConflict(DEFAULT_BINDINGS, "KeyJ")).toBeNull();
  });

  it("skips the excepted slot", () => {
    expect(findConflict(DEFAULT_BINDINGS, "KeyE", { action: "interact", index: 0 })).toBeNull();
  });
});

describe("assignKey", () => {
  it("binds a free code", () => {
    const r = assignKey(DEFAULT_BINDINGS, "interact", 1, "KeyF", "reject");
    expect(r).toEqual({
      ok: true,
      bindings: { ...DEFAULT_BINDINGS, interact: ["KeyE", "KeyF"] },
      swappedWith: null,
    });
  });

  it("does not change its input", () => {
    const before = structuredClone(DEFAULT_BINDINGS);
    assignKey(DEFAULT_BINDINGS, "throw", 0, "KeyE", "swap");
    assignKey(DEFAULT_BINDINGS, "interact", 1, "KeyF", "reject");
    expect(DEFAULT_BINDINGS).toEqual(before);
  });

  it("rejects a code another action uses in reject mode", () => {
    expect(assignKey(DEFAULT_BINDINGS, "throw", 0, "KeyE", "reject")).toEqual({
      ok: false,
      reason: "conflict",
      conflict: { action: "interact", index: 0 },
    });
  });

  it("swaps the two slots in swap mode and says which one changed", () => {
    const r = assignKey(DEFAULT_BINDINGS, "throw", 0, "KeyE", "swap");
    expect(r).toEqual({
      ok: true,
      bindings: { ...DEFAULT_BINDINGS, throw: ["KeyE", null], interact: ["KeyQ", null] },
      swappedWith: { action: "interact", index: 0 },
    });
  });

  it("swaps within one action", () => {
    const b = assigned(DEFAULT_BINDINGS, "moveUp", 1, "KeyW", "swap");
    expect(b.moveUp).toEqual(["ArrowUp", "KeyW"]);
  });

  it("moves a secondary into an empty secondary, leaving the other one empty", () => {
    const r = assignKey(DEFAULT_BINDINGS, "interact", 1, "ArrowUp", "swap");
    expect(r.ok && r.bindings.interact).toEqual(["KeyE", "ArrowUp"]);
    expect(r.ok && r.bindings.moveUp).toEqual(["KeyW", null]);
    expect(r.ok && r.swappedWith).toEqual({ action: "moveUp", index: 1 });
  });

  it("refuses a swap that would empty a primary", () => {
    expect(assignKey(DEFAULT_BINDINGS, "interact", 1, "KeyQ", "swap")).toEqual({
      ok: false,
      reason: "conflict",
      conflict: { action: "throw", index: 0 },
    });
  });

  it("refuses a swap that would hand Escape to another action", () => {
    expect(assignKey(DEFAULT_BINDINGS, "settings", 0, "KeyE", "swap")).toEqual({
      ok: false,
      reason: "conflict",
      conflict: { action: "interact", index: 0 },
    });
  });

  it("refuses reserved codes", () => {
    expect(assignKey(DEFAULT_BINDINGS, "interact", 0, "F5", "swap")).toEqual({
      ok: false,
      reason: "reserved",
    });
    expect(assignKey(DEFAULT_BINDINGS, "interact", 1, "Escape", "swap")).toEqual({
      ok: false,
      reason: "reserved",
    });
    expect(assignKey(DEFAULT_BINDINGS, "settings", 1, "Escape", "swap")).toEqual({
      ok: false,
      reason: "reserved",
    });
  });

  it("refuses Ctrl and Alt", () => {
    for (const code of ["ControlLeft", "ControlRight", "AltLeft", "AltRight"]) {
      expect(assignKey(DEFAULT_BINDINGS, "interact", 1, code, "swap"), code).toEqual({
        ok: false,
        reason: "reserved",
      });
    }
  });

  it("falls back to the defaults for a stored Ctrl or Alt binding, keeping the others", () => {
    const b = resolveBindings({
      moveUp: ["ControlLeft"],
      moveDown: ["KeyK", "AltRight"],
      interact: ["KeyI"],
    });
    expect(b.moveUp).toEqual(DEFAULT_BINDINGS.moveUp);
    expect(b.moveDown).toEqual(DEFAULT_BINDINGS.moveDown);
    expect(b.interact).toEqual(["KeyI", null]);
  });

  it("lets Escape go back to the settings primary", () => {
    const b = assigned(DEFAULT_BINDINGS, "settings", 0, "KeyP", "reject");
    expect(b.settings).toEqual(["KeyP", null]);
    expect(assigned(b, "settings", 0, "Escape", "reject").settings).toEqual(["Escape", null]);
  });

  it("accepts re-assigning the code a slot already has", () => {
    const r = assignKey(DEFAULT_BINDINGS, "interact", 0, "KeyE", "reject");
    expect(r).toEqual({ ok: true, bindings: DEFAULT_BINDINGS, swappedWith: null });
  });

  it("keeps every action bound, unique and storable over many random assignments", () => {
    let seed = 7;
    const next = (n: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    const codes = ["KeyE", "KeyQ", "KeyW", "ArrowUp", "Space", "KeyJ", "ShiftLeft", "Escape", "F5"];
    let b: ResolvedBindings = DEFAULT_BINDINGS;
    for (let i = 0; i < 500; i++) {
      const action = BINDING_ACTIONS[next(BINDING_ACTIONS.length)] ?? "interact";
      const index = next(2) as 0 | 1;
      const code = codes[next(codes.length)] ?? "KeyJ";
      const r = assignKey(b, action, index, code, next(2) === 0 ? "reject" : "swap");
      if (r.ok) b = r.bindings;
      if (i % 3 === 0) b = clearSecondary(b, action);
      for (const a of BINDING_ACTIONS) expect(b[a][0]).not.toBeNull();
      expectUnique(b);
      expect(storable(toStored(b))).toBe(true);
      expect(resolveBindings(toStored(b))).toEqual(b);
    }
  });
});

describe("clearSecondary", () => {
  it("removes the second key only", () => {
    const b = clearSecondary(DEFAULT_BINDINGS, "moveUp");
    expect(b.moveUp).toEqual(["KeyW", null]);
    expect(b.moveDown).toEqual(["KeyS", "ArrowDown"]);
    expect(DEFAULT_BINDINGS.moveUp).toEqual(["KeyW", "ArrowUp"]);
  });
});

describe("actionsForCode", () => {
  it("maps every bound code to its action", () => {
    const map = actionsForCode(DEFAULT_BINDINGS);
    expect(map.get("KeyW")).toEqual(["moveUp"]);
    expect(map.get("ArrowUp")).toEqual(["moveUp"]);
    expect(map.get("ShiftRight")).toEqual(["dash"]);
    expect(map.get("Escape")).toEqual(["settings"]);
    expect(map.get("KeyJ")).toBeUndefined();
    expect(map.size).toBe(allCodes(DEFAULT_BINDINGS).length);
  });
});
