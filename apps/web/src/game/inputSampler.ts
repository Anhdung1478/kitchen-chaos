import {
  actionsForCode,
  BINDING_ACTIONS,
  type BindingAction,
  type ResolvedBindings,
} from "./bindings";

/**
 * One fixed step of input: what `InputMsg` carries apart from `seq` (network-protocol.md §4).
 * The axes are raw −1/0/1; the server and the prediction clamp the length.
 */
export interface InputFrame {
  mx: -1 | 0 | 1;
  my: -1 | 0 | 1;
  dash: boolean;
  interact: boolean;
  throw: boolean;
  prep: boolean;
}

export const ZERO_INPUT: Readonly<InputFrame> = Object.freeze({
  mx: 0,
  my: 0,
  dash: false,
  interact: false,
  throw: false,
  prep: false,
});

export type SuspendReason = "overlay" | "capture" | "notPlaying";

/** What a keydown did: opened settings, touched the game, or nothing. */
export type KeyDownResult = "settings" | "game" | "ignored";

/** Actions that count once per press, not while held. */
const PRESS_ACTIONS = ["dash", "interact", "throw"] as const satisfies readonly BindingAction[];
type PressAction = (typeof PRESS_ACTIONS)[number];

function isPressAction(action: BindingAction): action is PressAction {
  return (PRESS_ACTIONS as readonly BindingAction[]).includes(action);
}

function sameBindings(a: ResolvedBindings, b: ResolvedBindings): boolean {
  return BINDING_ACTIONS.every((x) => a[x][0] === b[x][0] && a[x][1] === b[x][1]);
}

/**
 * The DOM-free sampler: fed key codes, read once per fixed step. Held codes count while
 * down; a code pressed since the last sample counts for that sample even if already released,
 * so a tap shorter than a step is never lost. Press actions count once per press.
 */
export class InputCore {
  private bindings: ResolvedBindings;
  private byCode: ReadonlyMap<string, readonly BindingAction[]>;
  private readonly held = new Set<string>();
  private readonly tapped = new Set<string>();
  private readonly pressed = new Set<PressAction>();
  private readonly reasons = new Set<SuspendReason>();

  constructor(bindings: ResolvedBindings) {
    this.bindings = bindings;
    this.byCode = actionsForCode(bindings);
  }

  /** New bindings release every key, so nothing stays held under an action it no longer has. */
  setBindings(b: ResolvedBindings): void {
    if (sameBindings(b, this.bindings)) return;
    this.bindings = b;
    this.byCode = actionsForCode(b);
    this.releaseAll();
  }

  isBound(code: string): boolean {
    return this.byCode.has(code);
  }

  /** A physical key went down. Auto-repeats change nothing. */
  keyDown(code: string, repeat: boolean): KeyDownResult {
    const actions = this.byCode.get(code);
    if (repeat || !actions) return "ignored";
    if (actions.includes("settings")) return this.reasons.has("capture") ? "ignored" : "settings";
    if (this.isSuspended()) return "ignored";
    for (const action of actions) {
      // A second key of an action already held is not a new press.
      if (isPressAction(action) && !this.isHeldByOther(action, code)) this.pressed.add(action);
    }
    this.held.add(code);
    this.tapped.add(code);
    return "game";
  }

  keyUp(code: string): void {
    this.held.delete(code);
  }

  /** Forgets every held key and every press not yet sampled. */
  releaseAll(): void {
    this.held.clear();
    this.tapped.clear();
    this.pressed.clear();
  }

  suspend(reason: SuspendReason): void {
    this.reasons.add(reason);
    this.releaseAll();
  }

  resume(reason: SuspendReason): void {
    this.reasons.delete(reason);
  }

  isSuspended(): boolean {
    return this.reasons.size > 0;
  }

  /** The frame for one fixed step. Consumes taps and presses, so the next step won't see them. */
  sample(): InputFrame {
    if (this.isSuspended()) {
      this.releaseAll();
      return { ...ZERO_INPUT };
    }
    const on = (action: BindingAction): number => (this.isActive(action) ? 1 : 0);
    const frame: InputFrame = {
      mx: axis(on("moveRight") - on("moveLeft")),
      my: axis(on("moveDown") - on("moveUp")),
      dash: this.pressed.has("dash"),
      interact: this.pressed.has("interact"),
      throw: this.pressed.has("throw"),
      prep: this.isActive("prepare"),
    };
    this.tapped.clear();
    this.pressed.clear();
    return frame;
  }

  private isHeldByOther(action: BindingAction, code: string): boolean {
    return this.bindings[action].some((c) => c !== null && c !== code && this.held.has(c));
  }

  private isActive(action: BindingAction): boolean {
    return this.bindings[action].some(
      (c) => c !== null && (this.held.has(c) || this.tapped.has(c)),
    );
  }
}

function axis(n: number): -1 | 0 | 1 {
  return n > 0 ? 1 : n < 0 ? -1 : 0;
}

/** Keys that scroll or jump the page; blocked during a match even when unbound. */
const SCROLL_CODES: ReadonlySet<string> = new Set([
  "Space",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "PageUp",
  "PageDown",
  "Home",
  "End",
]);

/** Keys whose browser action is never blocked. */
const NEVER_BLOCKED: ReadonlySet<string> = new Set(["Escape", "Tab", "F5", "F11", "F12"]);

interface MaybeEditable {
  tagName?: unknown;
  closest?: (selector: string) => unknown;
}

/** True for an input, textarea, select or contenteditable element (or inside one). */
function isTypingTarget(node: unknown): boolean {
  if (typeof node !== "object" || node === null) return false;
  const el = node as MaybeEditable;
  if (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT") return true;
  return (
    typeof el.closest === "function" &&
    el.closest('[contenteditable]:not([contenteditable="false"])') !== null
  );
}

/** Ctrl, Alt or Meta held with another key: a browser or system shortcut, not a game key. */
function isShortcut(e: KeyboardEvent): boolean {
  if (e.metaKey) return true;
  if (e.ctrlKey && e.code !== "ControlLeft" && e.code !== "ControlRight") return true;
  return e.altKey && e.code !== "AltLeft" && e.code !== "AltRight";
}

export interface InputTarget {
  addEventListener: Window["addEventListener"];
  removeEventListener: Window["removeEventListener"];
}

type InputDocument = Pick<
  Document,
  "addEventListener" | "removeEventListener" | "visibilityState" | "activeElement"
>;

/**
 * The browser adapter around `InputCore`: listens to the keyboard (by `KeyboardEvent.code`),
 * window blur and page visibility, and blocks browser defaults during a match.
 */
export class InputSampler {
  private readonly core: InputCore;
  private readonly target: InputTarget;
  private readonly doc: InputDocument;
  private blockDefaults = false;
  private attached = false;
  private readonly settingsListeners = new Set<() => void>();
  private readonly focusLostListeners = new Set<() => void>();

  constructor(opts: { target: InputTarget; doc: InputDocument; bindings: ResolvedBindings }) {
    this.core = new InputCore(opts.bindings);
    this.target = opts.target;
    this.doc = opts.doc;
  }

  attach(): void {
    if (this.attached) return;
    this.attached = true;
    this.target.addEventListener("keydown", this.handleKeyDown);
    this.target.addEventListener("keyup", this.handleKeyUp);
    this.target.addEventListener("blur", this.handleBlur);
    this.doc.addEventListener("visibilitychange", this.handleVisibility);
  }

  detach(): void {
    if (!this.attached) return;
    this.attached = false;
    this.target.removeEventListener("keydown", this.handleKeyDown);
    this.target.removeEventListener("keyup", this.handleKeyUp);
    this.target.removeEventListener("blur", this.handleBlur);
    this.doc.removeEventListener("visibilitychange", this.handleVisibility);
    this.core.releaseAll();
  }

  setBindings(b: ResolvedBindings): void {
    this.core.setBindings(b);
  }

  /** True while a match is on screen. */
  setBlockDefaults(on: boolean): void {
    this.blockDefaults = on;
  }

  suspend(r: SuspendReason): void {
    this.core.suspend(r);
  }

  resume(r: SuspendReason): void {
    this.core.resume(r);
  }

  isSuspended(): boolean {
    return this.core.isSuspended();
  }

  /** Called once per fixed step; consumes latched presses. */
  sample(): InputFrame {
    if (isTypingTarget(this.doc.activeElement)) {
      this.core.releaseAll();
      return { ...ZERO_INPUT };
    }
    return this.core.sample();
  }

  onOpenSettings(cb: () => void): () => void {
    this.settingsListeners.add(cb);
    return () => this.settingsListeners.delete(cb);
  }

  /** Window blur or the page becoming hidden. */
  onFocusLost(cb: () => void): () => void {
    this.focusLostListeners.add(cb);
    return () => this.focusLostListeners.delete(cb);
  }

  private isTyping(e: Event): boolean {
    return isTypingTarget(e.target) || isTypingTarget(this.doc.activeElement);
  }

  private blockIfGameKey(e: KeyboardEvent): void {
    if (!this.blockDefaults || this.core.isSuspended() || NEVER_BLOCKED.has(e.code)) return;
    if (this.core.isBound(e.code) || SCROLL_CODES.has(e.code)) e.preventDefault();
  }

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    if (this.isTyping(e)) {
      this.core.releaseAll();
      return;
    }
    if (isShortcut(e)) return;
    this.blockIfGameKey(e);
    if (this.core.keyDown(e.code, e.repeat) === "settings") {
      for (const cb of [...this.settingsListeners]) cb();
    }
  };

  private readonly handleKeyUp = (e: KeyboardEvent): void => {
    if (this.isTyping(e)) {
      this.core.releaseAll();
      return;
    }
    if (!isShortcut(e)) this.blockIfGameKey(e);
    this.core.keyUp(e.code);
  };

  private readonly handleBlur = (): void => {
    this.loseFocus();
  };

  private readonly handleVisibility = (): void => {
    if (this.doc.visibilityState === "hidden") this.loseFocus();
  };

  private loseFocus(): void {
    this.core.releaseAll();
    for (const cb of [...this.focusLostListeners]) cb();
  }
}
