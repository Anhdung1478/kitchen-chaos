import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { assignKey, DEFAULT_BINDINGS, type ResolvedBindings } from "./bindings";
import { InputCore, InputSampler, ZERO_INPUT, type InputFrame } from "./inputSampler";

const frame = (patch: Partial<InputFrame> = {}): InputFrame => ({ ...ZERO_INPUT, ...patch });

function rebound(
  b: ResolvedBindings,
  action: Parameters<typeof assignKey>[1],
  index: 0 | 1,
  code: string,
): ResolvedBindings {
  const r = assignKey(b, action, index, code, "reject");
  if (!r.ok) throw new Error(r.reason);
  return r.bindings;
}

describe("InputCore (pure)", () => {
  let core: InputCore;
  beforeEach(() => {
    core = new InputCore(DEFAULT_BINDINGS);
  });

  it("starts at zero", () => {
    expect(core.sample()).toEqual(ZERO_INPUT);
    expect(ZERO_INPUT).toEqual({
      mx: 0,
      my: 0,
      dash: false,
      interact: false,
      throw: false,
      prep: false,
    });
  });

  it("gives the held direction on every sample until release", () => {
    core.keyDown("KeyD", false);
    for (let i = 0; i < 5; i++) expect(core.sample()).toEqual(frame({ mx: 1 }));
    core.keyUp("KeyD");
    expect(core.sample()).toEqual(ZERO_INPUT);
  });

  it("uses raw axes: W is my −1, opposite keys cancel", () => {
    core.keyDown("KeyW", false);
    core.keyDown("KeyD", false);
    expect(core.sample()).toEqual(frame({ mx: 1, my: -1 }));
    core.keyDown("KeyA", false);
    expect(core.sample()).toEqual(frame({ mx: 0, my: -1 }));
    core.keyDown("KeyS", false);
    expect(core.sample()).toEqual(ZERO_INPUT);
  });

  it("keeps a movement tap shorter than one tick for exactly one sample", () => {
    core.keyDown("KeyA", false);
    core.keyUp("KeyA");
    expect(core.sample()).toEqual(frame({ mx: -1 }));
    expect(core.sample()).toEqual(ZERO_INPUT);
  });

  it("gives a press once, however long the key is held", () => {
    core.keyDown("KeyE", false);
    expect(core.sample()).toEqual(frame({ interact: true }));
    for (let i = 0; i < 3; i++) expect(core.sample()).toEqual(ZERO_INPUT);
  });

  it("keeps a tap of a press action for exactly one sample", () => {
    core.keyDown("KeyQ", false);
    core.keyUp("KeyQ");
    expect(core.sample()).toEqual(frame({ throw: true }));
    expect(core.sample()).toEqual(ZERO_INPUT);
  });

  it("ignores auto-repeat keydowns", () => {
    core.keyDown("ShiftLeft", false);
    expect(core.sample()).toEqual(frame({ dash: true }));
    core.keyDown("ShiftLeft", true);
    core.keyDown("ShiftLeft", true);
    expect(core.sample()).toEqual(ZERO_INPUT);
  });

  it("counts a new non-repeat keydown as a press even if its keyup was lost", () => {
    core.keyDown("KeyE", false);
    expect(core.sample().interact).toBe(true);
    core.keyDown("KeyE", false);
    expect(core.sample().interact).toBe(true);
  });

  it("gives one press for two taps inside one tick", () => {
    core.keyDown("KeyE", false);
    core.keyUp("KeyE");
    core.keyDown("KeyE", false);
    core.keyUp("KeyE");
    expect(core.sample()).toEqual(frame({ interact: true }));
    expect(core.sample()).toEqual(ZERO_INPUT);
  });

  it("holds prepare while held and for one sample on a tap", () => {
    core.keyDown("Space", false);
    core.keyUp("Space");
    expect(core.sample()).toEqual(frame({ prep: true }));
    expect(core.sample()).toEqual(ZERO_INPUT);
    core.keyDown("Space", false);
    for (let i = 0; i < 3; i++) expect(core.sample()).toEqual(frame({ prep: true }));
  });

  it("treats two keys of one action as one: no new edge, still held after one is released", () => {
    core.keyDown("ShiftLeft", false);
    expect(core.sample()).toEqual(frame({ dash: true }));
    core.keyDown("ShiftRight", false);
    expect(core.sample()).toEqual(ZERO_INPUT);
    core.keyUp("ShiftLeft");
    expect(core.sample()).toEqual(ZERO_INPUT);

    core.keyDown("KeyW", false);
    core.keyDown("ArrowUp", false);
    core.keyUp("KeyW");
    expect(core.sample()).toEqual(frame({ my: -1 }));
    core.keyUp("ArrowUp");
    expect(core.sample()).toEqual(ZERO_INPUT);
  });

  it("reports the settings key instead of latching it", () => {
    expect(core.keyDown("Escape", false)).toBe("settings");
    expect(core.keyDown("Escape", true)).toBe("ignored");
    expect(core.keyDown("KeyE", false)).toBe("game");
    expect(core.keyDown("KeyJ", false)).toBe("ignored");
    expect(core.sample()).toEqual(frame({ interact: true }));
  });

  it("returns zero while suspended and forgets keys pressed during the suspension", () => {
    core.keyDown("KeyD", false);
    core.keyDown("KeyE", false);
    core.suspend("overlay");
    expect(core.isSuspended()).toBe(true);
    expect(core.sample()).toEqual(ZERO_INPUT);
    core.keyDown("KeyW", false);
    core.keyDown("KeyQ", false);
    expect(core.sample()).toEqual(ZERO_INPUT);
    core.resume("overlay");
    expect(core.isSuspended()).toBe(false);
    expect(core.sample()).toEqual(ZERO_INPUT);
    core.keyDown("KeyD", true); // still physically down: auto-repeat does not bring it back
    expect(core.sample()).toEqual(ZERO_INPUT);
    core.keyDown("KeyD", false);
    expect(core.sample()).toEqual(frame({ mx: 1 }));
  });

  it("stays suspended until every reason is resumed", () => {
    core.suspend("overlay");
    core.suspend("notPlaying");
    core.resume("overlay");
    expect(core.isSuspended()).toBe(true);
    core.keyDown("KeyD", false);
    expect(core.sample()).toEqual(ZERO_INPUT);
    core.resume("notPlaying");
    expect(core.isSuspended()).toBe(false);
  });

  it("still reports the settings key while suspended, except during key capture", () => {
    core.suspend("overlay");
    expect(core.keyDown("Escape", false)).toBe("settings");
    core.suspend("capture");
    expect(core.keyDown("Escape", false)).toBe("ignored");
  });

  it("releases everything on releaseAll", () => {
    core.keyDown("KeyD", false);
    core.keyDown("KeyE", false);
    core.keyDown("Space", false);
    core.releaseAll();
    expect(core.sample()).toEqual(ZERO_INPUT);
  });

  it("follows new bindings and does not leave the old action stuck", () => {
    core.keyDown("KeyA", false);
    expect(core.sample()).toEqual(frame({ mx: -1 }));
    core.setBindings(rebound(DEFAULT_BINDINGS, "moveLeft", 0, "KeyJ"));
    expect(core.sample()).toEqual(ZERO_INPUT);
    core.keyUp("KeyA");
    core.keyDown("KeyA", false);
    expect(core.sample()).toEqual(ZERO_INPUT);
    core.keyDown("KeyJ", false);
    expect(core.sample()).toEqual(frame({ mx: -1 }));
  });

  it("keeps the state when set to equal bindings", () => {
    core.keyDown("KeyD", false);
    core.setBindings({ ...DEFAULT_BINDINGS });
    expect(core.sample()).toEqual(frame({ mx: 1 }));
  });

  it("knows which codes are bound", () => {
    expect(core.isBound("KeyW")).toBe(true);
    expect(core.isBound("Escape")).toBe(true);
    expect(core.isBound("KeyJ")).toBe(false);
  });

  it("returns a fresh frame every time", () => {
    const a = core.sample();
    a.mx = 1;
    expect(core.sample()).toEqual(ZERO_INPUT);
    expect(ZERO_INPUT.mx).toBe(0);
  });
});

function key(
  type: "keydown" | "keyup",
  code: string,
  init: KeyboardEventInit = {},
  on: EventTarget = window,
): KeyboardEvent {
  const e = new KeyboardEvent(type, { code, bubbles: true, cancelable: true, ...init });
  on.dispatchEvent(e);
  return e;
}
const down = (code: string, init?: KeyboardEventInit, on?: EventTarget): KeyboardEvent =>
  key("keydown", code, init, on);
const up = (code: string, init?: KeyboardEventInit, on?: EventTarget): KeyboardEvent =>
  key("keyup", code, init, on);

describe("InputSampler (DOM)", () => {
  let sampler: InputSampler;

  beforeEach(() => {
    sampler = new InputSampler({ target: window, doc: document, bindings: DEFAULT_BINDINGS });
    sampler.attach();
  });

  afterEach(() => {
    sampler.detach();
    document.body.innerHTML = "";
  });

  it("holds KeyD until keyup", () => {
    down("KeyD");
    for (let i = 0; i < 4; i++) expect(sampler.sample()).toEqual(frame({ mx: 1 }));
    up("KeyD");
    expect(sampler.sample()).toEqual(ZERO_INPUT);
  });

  it("combines W + D and cancels A + D", () => {
    down("KeyW");
    down("KeyD");
    expect(sampler.sample()).toEqual(frame({ mx: 1, my: -1 }));
    up("KeyW");
    down("KeyA");
    expect(sampler.sample()).toEqual(frame({ mx: 0 }));
  });

  it("latches a tap of E between two samples", () => {
    down("KeyE");
    up("KeyE");
    expect(sampler.sample()).toEqual(frame({ interact: true }));
    expect(sampler.sample()).toEqual(ZERO_INPUT);
  });

  it("gives one interact for a held E with repeats", () => {
    down("KeyE");
    expect(sampler.sample().interact).toBe(true);
    down("KeyE", { repeat: true });
    expect(sampler.sample().interact).toBe(false);
    down("KeyE", { repeat: true });
    up("KeyE");
    expect(sampler.sample().interact).toBe(false);
  });

  it("taps and holds Space for prep", () => {
    down("Space");
    up("Space");
    expect(sampler.sample().prep).toBe(true);
    expect(sampler.sample().prep).toBe(false);
    down("Space");
    expect(sampler.sample().prep).toBe(true);
    expect(sampler.sample().prep).toBe(true);
  });

  it("uses the physical code, not the character", () => {
    down("KeyD", { key: "q" });
    expect(sampler.sample()).toEqual(frame({ mx: 1 }));
    up("KeyD", { key: "q" });
    down("KeyZ", { key: "w" });
    expect(sampler.sample()).toEqual(ZERO_INPUT);
  });

  it("moves left with ArrowLeft, and follows setBindings", () => {
    down("ArrowLeft");
    expect(sampler.sample()).toEqual(frame({ mx: -1 }));
    up("ArrowLeft");
    sampler.setBindings({ ...DEFAULT_BINDINGS, moveLeft: ["KeyJ", null] });
    down("KeyA");
    down("ArrowLeft");
    expect(sampler.sample()).toEqual(ZERO_INPUT);
    down("KeyJ");
    expect(sampler.sample()).toEqual(frame({ mx: -1 }));
  });

  it("ignores typing in an input and never blocks its defaults", () => {
    sampler.setBlockDefaults(true);
    const input = document.createElement("input");
    document.body.append(input);
    input.focus();
    for (const code of ["KeyW", "KeyA", "KeyS", "KeyD", "Space", "KeyE"]) {
      const e = down(code, {}, input);
      expect(e.defaultPrevented, code).toBe(false);
      expect(sampler.sample()).toEqual(ZERO_INPUT);
      up(code, {}, input);
    }
    expect(sampler.sample()).toEqual(ZERO_INPUT);
  });

  it("ignores typing in a textarea, a select and a contenteditable element", () => {
    sampler.setBlockDefaults(true);
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    const inner = document.createElement("span");
    editable.append(inner);
    const nodes = [document.createElement("textarea"), document.createElement("select"), inner];
    document.body.append(...nodes.slice(0, 2), editable);
    for (const node of nodes) {
      const e = down("KeyD", {}, node);
      expect(e.defaultPrevented).toBe(false);
      expect(sampler.sample()).toEqual(ZERO_INPUT);
    }
  });

  it("releases held keys when focus moves into a text field", () => {
    down("KeyD");
    expect(sampler.sample()).toEqual(frame({ mx: 1 }));
    const input = document.createElement("input");
    document.body.append(input);
    input.focus();
    expect(sampler.sample()).toEqual(ZERO_INPUT);
    input.blur();
    expect(sampler.sample()).toEqual(ZERO_INPUT);
  });

  it("ignores Ctrl, Alt and Meta combinations so browser shortcuts work", () => {
    sampler.setBlockDefaults(true);
    for (const mod of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }]) {
      const e = down("KeyD", mod);
      expect(e.defaultPrevented).toBe(false);
      expect(sampler.sample()).toEqual(ZERO_INPUT);
      up("KeyD", mod);
    }
  });

  it("still releases a key whose keyup comes with a modifier held", () => {
    down("KeyD");
    up("KeyD", { ctrlKey: true });
    sampler.sample();
    expect(sampler.sample()).toEqual(ZERO_INPUT);
  });

  it("works with Shift held (dash) and with a bound Ctrl key", () => {
    down("ShiftLeft", { shiftKey: true });
    down("KeyD", { shiftKey: true });
    expect(sampler.sample()).toEqual(frame({ mx: 1, dash: true }));
    sampler.setBindings(rebound(DEFAULT_BINDINGS, "throw", 1, "ControlLeft"));
    down("ControlLeft", { ctrlKey: true });
    expect(sampler.sample()).toEqual(frame({ throw: true }));
  });

  it("returns zero while suspended and needs a new keydown after resume", () => {
    down("KeyD");
    sampler.suspend("overlay");
    expect(sampler.isSuspended()).toBe(true);
    expect(sampler.sample()).toEqual(ZERO_INPUT);
    sampler.resume("overlay");
    expect(sampler.sample()).toEqual(ZERO_INPUT);
    down("KeyD", { repeat: true });
    expect(sampler.sample()).toEqual(ZERO_INPUT);
    up("KeyD");
    down("KeyD");
    expect(sampler.sample()).toEqual(frame({ mx: 1 }));
  });

  it("calls onOpenSettings on Escape, but not during key capture", () => {
    const open = vi.fn();
    const off = sampler.onOpenSettings(open);
    const e = down("Escape");
    expect(open).toHaveBeenCalledTimes(1);
    expect(sampler.sample()).toEqual(ZERO_INPUT);
    down("Escape", { repeat: true });
    expect(open).toHaveBeenCalledTimes(1);
    sampler.suspend("overlay");
    down("Escape");
    expect(open).toHaveBeenCalledTimes(2);
    sampler.suspend("capture");
    down("Escape");
    expect(open).toHaveBeenCalledTimes(2);
    sampler.resume("capture");
    sampler.resume("overlay");
    off();
    down("Escape");
    expect(open).toHaveBeenCalledTimes(2);
    expect(e.defaultPrevented).toBe(false);
  });

  it("does not open settings while typing", () => {
    const open = vi.fn();
    sampler.onOpenSettings(open);
    const input = document.createElement("input");
    document.body.append(input);
    input.focus();
    down("Escape", {}, input);
    expect(open).not.toHaveBeenCalled();
  });

  it("releases everything and calls onFocusLost on window blur", () => {
    const lost = vi.fn();
    sampler.onFocusLost(lost);
    down("KeyW");
    down("KeyE");
    window.dispatchEvent(new FocusEvent("blur"));
    expect(lost).toHaveBeenCalledTimes(1);
    expect(sampler.sample()).toEqual(ZERO_INPUT);
  });

  it("releases everything and calls onFocusLost when the page is hidden", () => {
    const fakeDoc = Object.assign(new EventTarget(), {
      visibilityState: "visible" as DocumentVisibilityState,
      activeElement: null as Element | null,
    });
    const target = new EventTarget() as unknown as Window;
    const s = new InputSampler({ target, doc: fakeDoc, bindings: DEFAULT_BINDINGS });
    s.attach();
    const lost = vi.fn();
    s.onFocusLost(lost);
    down("KeyW", {}, target);
    fakeDoc.dispatchEvent(new Event("visibilitychange"));
    expect(lost).not.toHaveBeenCalled();
    expect(s.sample()).toEqual(frame({ my: -1 }));
    fakeDoc.visibilityState = "hidden";
    fakeDoc.dispatchEvent(new Event("visibilitychange"));
    expect(lost).toHaveBeenCalledTimes(1);
    expect(s.sample()).toEqual(ZERO_INPUT);
    s.detach();
  });

  it("blocks defaults of bound and scrolling keys only while blocking is on and active", () => {
    expect(down("Space").defaultPrevented).toBe(false);
    sampler.setBlockDefaults(true);
    expect(down("Space").defaultPrevented).toBe(true);
    expect(up("Space").defaultPrevented).toBe(true);
    expect(down("Space", { repeat: true }).defaultPrevented).toBe(true);
    expect(down("KeyW").defaultPrevented).toBe(true);
    for (const code of ["PageUp", "PageDown", "Home", "End"]) {
      expect(down(code).defaultPrevented, code).toBe(true);
    }
    sampler.setBindings({ ...DEFAULT_BINDINGS, moveUp: ["KeyI", null] });
    expect(down("ArrowUp").defaultPrevented).toBe(true); // a scrolling key even when unbound
    expect(down("KeyW").defaultPrevented).toBe(false); // no longer bound
    for (const code of ["Escape", "Tab", "F5", "F11", "F12", "KeyJ"]) {
      expect(down(code).defaultPrevented, code).toBe(false);
    }
    sampler.suspend("overlay"); // the overlay's buttons need Space and Enter
    expect(down("Space").defaultPrevented).toBe(false);
    sampler.resume("overlay");
    expect(down("Space").defaultPrevented).toBe(true);
    sampler.setBlockDefaults(false);
    expect(down("Space").defaultPrevented).toBe(false);
  });

  it("listens only between attach and detach", () => {
    sampler.detach();
    down("KeyD");
    expect(sampler.sample()).toEqual(ZERO_INPUT);
    sampler.attach();
    sampler.attach(); // twice is harmless: one press is one press
    down("KeyE");
    expect(sampler.sample()).toEqual(frame({ interact: true }));
    expect(sampler.sample()).toEqual(ZERO_INPUT);
  });

  it("releases held keys on detach", () => {
    down("KeyD");
    sampler.detach();
    expect(sampler.sample()).toEqual(ZERO_INPUT);
  });
});
