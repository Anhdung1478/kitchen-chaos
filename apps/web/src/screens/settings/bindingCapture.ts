import { assignKey, type BindingAction, type ResolvedBindings } from "../../game/bindings";

/** The key-capture state machine of the Controls tab. */
export type CaptureState =
  | { t: "idle" }
  | { t: "capturing"; action: BindingAction; index: 0 | 1; error: "reserved" | "refused" | null }
  | {
      t: "conflict";
      action: BindingAction;
      index: 0 | 1;
      code: string;
      with: { action: BindingAction; index: 0 | 1 };
    };

export type CaptureEvent =
  | { t: "start"; action: BindingAction; index: 0 | 1 }
  | { t: "key"; code: string }
  | { t: "swap" }
  | { t: "cancel" };

const IDLE: CaptureState = { t: "idle" };

/** `bindings` is non-null only when they changed. Escape cancels, so it can never be bound here. */
export function captureReducer(
  s: CaptureState,
  e: CaptureEvent,
  b: ResolvedBindings,
): { state: CaptureState; bindings: ResolvedBindings | null } {
  const unchanged = { state: s, bindings: null };
  switch (e.t) {
    case "start":
      return {
        state: { t: "capturing", action: e.action, index: e.index, error: null },
        bindings: null,
      };
    case "cancel":
      return { state: IDLE, bindings: null };
    case "swap": {
      if (s.t !== "conflict") return unchanged;
      const r = assignKey(b, s.action, s.index, s.code, "swap");
      if (r.ok) return { state: IDLE, bindings: r.bindings };
      return {
        state: { t: "capturing", action: s.action, index: s.index, error: "refused" },
        bindings: null,
      };
    }
    case "key": {
      if (s.t === "idle") return unchanged;
      if (e.code === "Escape") return { state: IDLE, bindings: null };
      if (s.t === "conflict") return unchanged;
      // The slot already holds this key: nothing changes, so nothing is saved.
      if (b[s.action][s.index] === e.code) return { state: IDLE, bindings: null };
      const r = assignKey(b, s.action, s.index, e.code, "reject");
      if (r.ok) return { state: IDLE, bindings: r.bindings };
      if (r.reason === "reserved" || !r.conflict) {
        return { state: { ...s, error: "reserved" }, bindings: null };
      }
      return {
        state: {
          t: "conflict",
          action: s.action,
          index: s.index,
          code: e.code,
          with: r.conflict,
        },
        bindings: null,
      };
    }
  }
}
