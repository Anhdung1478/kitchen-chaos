import { describe, expect, it } from "vitest";
import { DEFAULT_BINDINGS } from "../../game/bindings";
import { captureReducer, type CaptureState } from "./bindingCapture";

const IDLE: CaptureState = { t: "idle" };
const start = (s: CaptureState): CaptureState =>
  captureReducer(s, { t: "start", action: "throw", index: 0 }, DEFAULT_BINDINGS).state;

describe("captureReducer", () => {
  it("start puts the slot in capturing with no error", () => {
    const r = captureReducer(IDLE, { t: "start", action: "throw", index: 0 }, DEFAULT_BINDINGS);
    expect(r).toEqual({
      state: { t: "capturing", action: "throw", index: 0, error: null },
      bindings: null,
    });
  });

  it("a free key is assigned and capture ends", () => {
    const r = captureReducer(start(IDLE), { t: "key", code: "KeyR" }, DEFAULT_BINDINGS);
    expect(r.state).toEqual({ t: "idle" });
    expect(r.bindings?.throw).toEqual(["KeyR", null]);
  });

  it("a key another slot holds is a conflict, and swap exchanges the two keys", () => {
    const c = captureReducer(start(IDLE), { t: "key", code: "KeyE" }, DEFAULT_BINDINGS);
    expect(c.bindings).toBeNull();
    expect(c.state).toEqual({
      t: "conflict",
      action: "throw",
      index: 0,
      code: "KeyE",
      with: { action: "interact", index: 0 },
    });
    const s = captureReducer(c.state, { t: "swap" }, DEFAULT_BINDINGS);
    expect(s.state).toEqual({ t: "idle" });
    expect(s.bindings?.throw[0]).toBe("KeyE");
    expect(s.bindings?.interact[0]).toBe("KeyQ");
  });

  it("a reserved key keeps capturing with an error", () => {
    const r = captureReducer(start(IDLE), { t: "key", code: "F5" }, DEFAULT_BINDINGS);
    expect(r).toEqual({
      state: { t: "capturing", action: "throw", index: 0, error: "reserved" },
      bindings: null,
    });
  });

  it("Escape cancels capturing and a conflict without changing anything", () => {
    const capturing = start(IDLE);
    expect(captureReducer(capturing, { t: "key", code: "Escape" }, DEFAULT_BINDINGS)).toEqual({
      state: { t: "idle" },
      bindings: null,
    });
    const c = captureReducer(capturing, { t: "key", code: "KeyE" }, DEFAULT_BINDINGS).state;
    expect(captureReducer(c, { t: "cancel" }, DEFAULT_BINDINGS).state).toEqual({ t: "idle" });
    expect(captureReducer(c, { t: "key", code: "Escape" }, DEFAULT_BINDINGS).state).toEqual({
      t: "idle",
    });
  });

  it("other keys are ignored while a conflict waits for a choice", () => {
    const c = captureReducer(start(IDLE), { t: "key", code: "KeyE" }, DEFAULT_BINDINGS).state;
    const r = captureReducer(c, { t: "key", code: "KeyR" }, DEFAULT_BINDINGS);
    expect(r).toEqual({ state: c, bindings: null });
  });

  it("key and swap while idle do nothing", () => {
    expect(captureReducer(IDLE, { t: "key", code: "KeyR" }, DEFAULT_BINDINGS)).toEqual({
      state: IDLE,
      bindings: null,
    });
    expect(captureReducer(IDLE, { t: "swap" }, DEFAULT_BINDINGS).state).toEqual(IDLE);
  });

  it("a swap the rules refuse goes back to capturing with the refused error", () => {
    // The secondary of throw is empty: swapping with interact's primary would empty a primary.
    const s = captureReducer(
      {
        t: "conflict",
        action: "throw",
        index: 1,
        code: "KeyE",
        with: { action: "interact", index: 0 },
      },
      { t: "swap" },
      DEFAULT_BINDINGS,
    );
    expect(s.bindings).toBeNull();
    expect(s.state).toEqual({ t: "capturing", action: "throw", index: 1, error: "refused" });
  });

  it("assigning a slot the key it already holds changes nothing", () => {
    const r = captureReducer(start(IDLE), { t: "key", code: "KeyQ" }, DEFAULT_BINDINGS);
    expect(r).toEqual({ state: { t: "idle" }, bindings: null });
  });
});
