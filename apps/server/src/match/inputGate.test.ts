import { describe, expect, it } from "vitest";
import { INPUT_CREDITS_MAX, type InputMsg } from "@kc/shared";
import { SlotInputGuard, checkInput } from "./inputGate";

function input(fields: Partial<InputMsg> = {}): InputMsg {
  return { seq: 1, mx: 0, my: 0, prep: false, ...fields };
}

/** A value that is not an InputMsg, as a hostile client can send it. */
function hostile(value: unknown): InputMsg {
  return value as InputMsg;
}

describe("checkInput", () => {
  it("accepts a well-formed input in play and returns a clean copy", () => {
    const result = checkInput(input({ seq: 4, mx: 0.3, my: 0.4, interact: true }), "playing", true);
    expect(result).toEqual({
      verdict: "accepted",
      input: { seq: 4, mx: 0.3, my: 0.4, prep: false, interact: true },
    });
  });

  it("keeps dash, interact, throw and prep and drops unknown fields", () => {
    const raw = hostile({
      seq: 2,
      mx: 0,
      my: 0,
      prep: true,
      dash: true,
      throw: true,
      x: 900,
      __proto__: { evil: 1 },
    });
    const result = checkInput(raw, "playing", true);
    expect(result).toEqual({
      verdict: "accepted",
      input: { seq: 2, mx: 0, my: 0, prep: true, dash: true, throw: true },
    });
    if (result.verdict === "accepted") {
      expect(Object.getPrototypeOf(result.input)).toBe(Object.prototype);
    }
  });

  it("clamps the move vector to length 1", () => {
    expect(checkInput(input({ mx: 3, my: 4 }), "playing", true)).toEqual({
      verdict: "accepted",
      input: { seq: 1, mx: 0.6, my: 0.8, prep: false },
    });
  });

  it("clamps a single out-of-range axis", () => {
    expect(checkInput(input({ mx: -5, my: 0 }), "playing", true)).toEqual({
      verdict: "accepted",
      input: { seq: 1, mx: -1, my: 0, prep: false },
    });
  });

  it("leaves a vector shorter than 1 unchanged", () => {
    expect(checkInput(input({ mx: 0.3, my: 0.4 }), "playing", true)).toEqual({
      verdict: "accepted",
      input: { seq: 1, mx: 0.3, my: 0.4, prep: false },
    });
  });

  it("refuses non-finite numbers", () => {
    expect(checkInput(input({ mx: Number.NaN }), "playing", true).verdict).toBe("invalid");
    expect(checkInput(input({ my: Number.NEGATIVE_INFINITY }), "playing", true).verdict).toBe(
      "invalid",
    );
    expect(checkInput(input({ seq: Number.POSITIVE_INFINITY }), "playing", true).verdict).toBe(
      "invalid",
    );
    expect(checkInput(input({ seq: Number.NaN }), "playing", true).verdict).toBe("invalid");
  });

  it("refuses a seq that is negative, fractional or not a safe integer", () => {
    for (const seq of [-1, 1.5, 2 ** 53]) {
      expect(checkInput(input({ seq }), "playing", true).verdict).toBe("invalid");
    }
  });

  it("refuses wrong types", () => {
    const cases: unknown[] = [
      null,
      undefined,
      7,
      "input",
      [],
      { mx: 0, my: 0, prep: false },
      { seq: "1", mx: 0, my: 0, prep: false },
      { seq: 1n, mx: 0, my: 0, prep: false },
      { seq: 1, mx: "0", my: 0, prep: false },
      { seq: 1, mx: 0, my: null, prep: false },
      { seq: 1, mx: 0, my: 0 },
      { seq: 1, mx: 0, my: 0, prep: 1 },
      { seq: 1, mx: 0, my: 0, prep: false, dash: false },
      { seq: 1, mx: 0, my: 0, prep: false, interact: 1 },
      { seq: 1, mx: 0, my: 0, prep: false, throw: "yes" },
    ];
    for (const value of cases) {
      expect(checkInput(hostile(value), "playing", true).verdict, String(value)).toBe("invalid");
    }
  });

  it("refuses input outside the playing phase", () => {
    expect(checkInput(input(), "countdown", true)).toEqual({ verdict: "wrong_phase" });
    expect(checkInput(input(), "finished", true)).toEqual({ verdict: "wrong_phase" });
  });

  it("refuses input for a slot that is not in the match, before anything else", () => {
    expect(checkInput(input(), "playing", false)).toEqual({ verdict: "not_in_match" });
    expect(checkInput(hostile(null), "countdown", false)).toEqual({ verdict: "not_in_match" });
  });

  it("never throws, even for a payload whose fields throw when read", () => {
    const trap = new Proxy(
      {},
      {
        get() {
          throw new Error("trap");
        },
      },
    );
    expect(checkInput(hostile(trap), "playing", true)).toEqual({ verdict: "invalid" });
  });

  it("checks the phase before the shape", () => {
    expect(checkInput(hostile(null), "countdown", true)).toEqual({ verdict: "wrong_phase" });
  });
});

describe("SlotInputGuard", () => {
  it("accepts increasing seqs, gaps included", () => {
    const guard = new SlotInputGuard();
    expect(guard.admit(1, 100)).toBe("accepted");
    expect(guard.admit(2, 100)).toBe("accepted");
    expect(guard.admit(7, 100)).toBe("accepted");
  });

  it("refuses seq 0, a repeated seq and one going backwards", () => {
    const guard = new SlotInputGuard();
    expect(guard.admit(0, 100)).toBe("invalid");
    expect(guard.admit(5, 100)).toBe("accepted");
    expect(guard.admit(5, 100)).toBe("invalid");
    expect(guard.admit(4, 100)).toBe("invalid");
    expect(guard.admit(6, 100)).toBe("accepted");
  });

  it("refuses a seq more than a second ahead of the elapsed ticks, without recording it", () => {
    const guard = new SlotInputGuard();
    expect(guard.admit(161, 100)).toBe("invalid");
    expect(guard.admit(1, 100)).toBe("accepted");
    expect(guard.admit(160, 100)).toBe("accepted");
  });

  it("allows INPUT_CREDITS_MAX inputs between two ticks and refuses the rest", () => {
    const guard = new SlotInputGuard();
    for (let seq = 1; seq <= INPUT_CREDITS_MAX; seq += 1) {
      expect(guard.admit(seq, 1000)).toBe("accepted");
    }
    expect(guard.admit(INPUT_CREDITS_MAX + 1, 1000)).toBe("too_many");
    guard.nextTick();
    expect(guard.admit(INPUT_CREDITS_MAX + 1, 1000)).toBe("accepted");
  });

  it("starts the sequence again with a session, so a rejoining client can resume at ack + 1", () => {
    const guard = new SlotInputGuard();
    expect(guard.admit(50, 100)).toBe("accepted");
    guard.startSession(30, 100);
    expect(guard.admit(30, 100)).toBe("invalid");
    expect(guard.admit(31, 100)).toBe("accepted");
  });

  it("refuses a first seq the session is too young for, and still accepts ack + 1", () => {
    const guard = new SlotInputGuard();
    guard.startSession(1323, 5000);
    expect(guard.admit(1780, 5002)).toBe("invalid");
    expect(guard.admit(1326, 5001)).toBe("invalid");
    expect(guard.admit(1324, 5002)).toBe("accepted");
  });

  it("gives a second of slack after the session's first input, for a client clock that runs fast", () => {
    const guard = new SlotInputGuard();
    guard.startSession(10, 100);
    expect(guard.admit(11, 100)).toBe("accepted");
    expect(guard.admit(81, 110)).toBe("invalid");
    expect(guard.admit(80, 110)).toBe("accepted");
  });

  it("never locks a slot whose first input was lost: the limit grows with time", () => {
    const guard = new SlotInputGuard();
    guard.startSession(10, 100);
    expect(guard.admit(13, 101)).toBe("invalid");
    expect(guard.admit(14, 103)).toBe("accepted");
  });

  it("a new session gains no extra inputs in the same tick", () => {
    const guard = new SlotInputGuard();
    for (let seq = 1; seq <= INPUT_CREDITS_MAX; seq += 1) guard.admit(seq, 1000);
    guard.startSession(0, 1000);
    expect(guard.admit(1, 1000)).toBe("too_many");
    guard.nextTick();
    expect(guard.admit(1, 1000)).toBe("accepted");
  });
});
