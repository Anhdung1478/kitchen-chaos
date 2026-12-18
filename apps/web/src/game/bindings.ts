import { KEY_ACTIONS, type KeyAction, type SettingsDto } from "../net/protocol";

/** A rebindable action (game-design.md §2): the shared list. */
export type BindingAction = KeyAction;

/** The actions in settings-table order. */
export const BINDING_ACTIONS: readonly BindingAction[] = KEY_ACTIONS;

/** One or two `KeyboardEvent.code` values; the primary is never empty. */
export type KeyPair = readonly [primary: string, secondary: string | null];

/** A complete binding set: every action has a pair, and no code is bound twice. */
export type ResolvedBindings = Readonly<Record<BindingAction, KeyPair>>;

/** What the settings store keeps: only actions that differ from the defaults. */
export type StoredKeyBindings = SettingsDto["keyBindings"];

/** A binding slot: an action's primary (0) or secondary (1) key. */
export interface BindingSlot {
  action: BindingAction;
  index: 0 | 1;
}

/** A frozen pair, so shared constants can't be changed at run time. */
function frozenPair(primary: string, secondary: string | null): KeyPair {
  return Object.freeze([primary, secondary] as const);
}

/** The keys of game-design.md §2. Frozen deeply. */
export const DEFAULT_BINDINGS: ResolvedBindings = Object.freeze({
  moveUp: frozenPair("KeyW", "ArrowUp"),
  moveDown: frozenPair("KeyS", "ArrowDown"),
  moveLeft: frozenPair("KeyA", "ArrowLeft"),
  moveRight: frozenPair("KeyD", "ArrowRight"),
  interact: frozenPair("KeyE", null),
  prepare: frozenPair("Space", null),
  dash: frozenPair("ShiftLeft", "ShiftRight"),
  throw: frozenPair("KeyQ", null),
  settings: frozenPair("Escape", null),
});

const RESERVED_CODES: ReadonlySet<string> = new Set([
  "Tab",
  "Escape",
  "F1",
  "F2",
  "F3",
  "F4",
  "F5",
  "F6",
  "F7",
  "F8",
  "F9",
  "F10",
  "F11",
  "F12",
  // The browser acts on these while they are held (Ctrl+W closes the tab, Alt+Left goes back).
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
]);

/** The shared settings schema's rule for a stored key code. */
const STORABLE_CODE = /^[A-Za-z0-9]{1,32}$/;

/** True for codes that can't be bound: browser and system keys, and codes the settings can't store. */
export function isReservedCode(code: string): boolean {
  return RESERVED_CODES.has(code) || !STORABLE_CODE.test(code);
}

/** Whether `code` may sit in this slot: Escape only as the settings primary. */
function allowedIn(action: BindingAction, index: 0 | 1, code: string): boolean {
  if (code === "Escape") return action === "settings" && index === 0;
  return !isReservedCode(code);
}

function samePair(a: KeyPair, b: KeyPair): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

/** A stored entry as a pair, or null when it is not a valid entry for this action. */
function parseEntry(action: BindingAction, entry: unknown): KeyPair | null {
  if (!Array.isArray(entry) || entry.length < 1 || entry.length > 2) return null;
  const [primary, secondary = null] = entry as unknown[];
  if (typeof primary !== "string" || !allowedIn(action, 0, primary)) return null;
  if (secondary === null) return [primary, null];
  if (typeof secondary !== "string" || !allowedIn(action, 1, secondary)) return null;
  if (secondary === primary) return null;
  return [primary, secondary];
}

function codesOf(pair: KeyPair): string[] {
  return pair[1] === null ? [pair[0]] : [pair[0], pair[1]];
}

/**
 * Builds a complete binding set from stored settings. Entries that are not arrays of one or
 * two valid codes, unknown actions and reserved codes are ignored; an entry whose code is
 * already taken (by an earlier entry or by an action keeping its default) is ignored too.
 * An ignored entry leaves its action on the default keys, so no code is ever bound twice.
 */
export function resolveBindings(stored: unknown): ResolvedBindings {
  const source: Record<string, unknown> =
    typeof stored === "object" && stored !== null && !Array.isArray(stored)
      ? (stored as Record<string, unknown>)
      : {};
  const custom = new Map<BindingAction, KeyPair>();
  for (const action of BINDING_ACTIONS) {
    const pair = Object.hasOwn(source, action) ? parseEntry(action, source[action]) : null;
    if (pair) custom.set(action, pair);
  }

  // Drop the first entry that collides, then start over: a dropped entry's action takes its
  // default keys back, which can push out an entry accepted before. Ends after ≤ 9 rounds.
  for (;;) {
    const taken = new Set<string>();
    for (const action of BINDING_ACTIONS) {
      if (!custom.has(action)) codesOf(DEFAULT_BINDINGS[action]).forEach((c) => taken.add(c));
    }
    let dropped = false;
    for (const [action, pair] of custom) {
      const codes = codesOf(pair);
      if (codes.some((c) => taken.has(c))) {
        custom.delete(action);
        dropped = true;
        break;
      }
      codes.forEach((c) => taken.add(c));
    }
    if (!dropped) break;
  }

  return Object.fromEntries(
    BINDING_ACTIONS.map((action) => [action, custom.get(action) ?? DEFAULT_BINDINGS[action]]),
  ) as Record<BindingAction, KeyPair>;
}

/** The settings form of a binding set: only the actions that differ from the defaults. */
export function toStored(b: ResolvedBindings): StoredKeyBindings {
  const stored: StoredKeyBindings = {};
  for (const action of BINDING_ACTIONS) {
    if (!samePair(b[action], DEFAULT_BINDINGS[action])) stored[action] = codesOf(b[action]);
  }
  return stored;
}

/** The first slot (table order, primary first) holding `code`, skipping `except`. */
export function findConflict(
  b: ResolvedBindings,
  code: string,
  except?: BindingSlot,
): BindingSlot | null {
  for (const action of BINDING_ACTIONS) {
    for (const index of [0, 1] as const) {
      if (except && except.action === action && except.index === index) continue;
      if (b[action][index] === code) return { action, index };
    }
  }
  return null;
}

function withSlot(pair: KeyPair, index: 0 | 1, code: string | null): KeyPair {
  if (index === 0) return [code ?? pair[0], pair[1]];
  return [pair[0], code];
}

function withSlots(
  b: ResolvedBindings,
  changes: readonly { slot: BindingSlot; code: string | null }[],
): ResolvedBindings {
  const next: Record<BindingAction, KeyPair> = { ...b };
  for (const { slot, code } of changes) {
    next[slot.action] = withSlot(next[slot.action], slot.index, code);
  }
  return next;
}

export type AssignResult =
  | { ok: true; bindings: ResolvedBindings; swappedWith: BindingSlot | null }
  | { ok: false; reason: "reserved" | "conflict"; conflict?: BindingSlot };

/**
 * Puts `code` in one slot. A code another slot holds is refused in "reject" mode; in "swap"
 * mode that slot gets this slot's old key (`swappedWith` names it). A swap that would leave a
 * primary empty, or hand Escape to anything but the settings primary, is refused as a conflict.
 */
export function assignKey(
  b: ResolvedBindings,
  action: BindingAction,
  index: 0 | 1,
  code: string,
  mode: "reject" | "swap",
): AssignResult {
  if (!allowedIn(action, index, code)) return { ok: false, reason: "reserved" };
  const target: BindingSlot = { action, index };
  const conflict = findConflict(b, code, target);
  if (!conflict) {
    return { ok: true, bindings: withSlots(b, [{ slot: target, code }]), swappedWith: null };
  }
  if (mode === "reject") return { ok: false, reason: "conflict", conflict };

  const old = b[action][index];
  const refused =
    old === null ? conflict.index === 0 : !allowedIn(conflict.action, conflict.index, old);
  if (refused) return { ok: false, reason: "conflict", conflict };
  const bindings = withSlots(b, [
    { slot: conflict, code: old },
    { slot: target, code },
  ]);
  return { ok: true, bindings, swappedWith: conflict };
}

/** Removes an action's second key. */
export function clearSecondary(b: ResolvedBindings, action: BindingAction): ResolvedBindings {
  return withSlots(b, [{ slot: { action, index: 1 }, code: null }]);
}

/** Every bound code and the actions it triggers (one each in a resolved set), in table order. */
export function actionsForCode(b: ResolvedBindings): ReadonlyMap<string, readonly BindingAction[]> {
  const map = new Map<string, BindingAction[]>();
  for (const action of BINDING_ACTIONS) {
    for (const code of codesOf(b[action])) {
      const list = map.get(code);
      if (list) list.push(action);
      else map.set(code, [action]);
    }
  }
  return map;
}
