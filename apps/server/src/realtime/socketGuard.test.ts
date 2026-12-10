import { describe, expect, it } from "vitest";
import { LIMITS } from "../config/limits";
import { ManualClock } from "../time/manualClock";
import { SocketGuard } from "./socketGuard";

function repeat(times: number, fn: () => boolean): boolean[] {
  return Array.from({ length: times }, fn);
}

describe("SocketGuard", () => {
  it("allows 90 inputs per second, refuses the 91st, and allows again a second later", () => {
    const clock = new ManualClock();
    const guard = new SocketGuard(clock);
    expect(LIMITS.socketInputs).toEqual({ limit: 90, windowMs: 1000 });
    expect(repeat(90, () => guard.allowInput("a")).every(Boolean)).toBe(true);
    expect(guard.allowInput("a")).toBe(false);
    expect(guard.allowInput("b")).toBe(true); // keyed by socket
    clock.advance(999);
    expect(guard.allowInput("a")).toBe(false);
    clock.advance(1);
    expect(guard.allowInput("a")).toBe(true);
  });

  it("allows 10 lobby requests per second and refuses the 11th", () => {
    const clock = new ManualClock();
    const guard = new SocketGuard(clock);
    expect(repeat(10, () => guard.allowLobby("a")).every(Boolean)).toBe(true);
    expect(guard.allowLobby("a")).toBe(false);
    clock.advance(1000);
    expect(guard.allowLobby("a")).toBe(true);
  });

  it("tolerates 20 invalid payloads in 10 s and reports the 21st", () => {
    const clock = new ManualClock();
    const guard = new SocketGuard(clock);
    expect(repeat(20, () => guard.recordInvalid("a"))).toEqual(Array<boolean>(20).fill(false));
    expect(guard.recordInvalid("a")).toBe(true);
    expect(guard.recordInvalid("a")).toBe(true); // stays over the limit
    expect(guard.recordInvalid("b")).toBe(false);
  });

  it("drops invalid payloads older than 10 s from the count", () => {
    const clock = new ManualClock();
    const guard = new SocketGuard(clock);
    repeat(15, () => guard.recordInvalid("a"));
    clock.advance(5000);
    repeat(5, () => guard.recordInvalid("a")); // 20 in the window
    clock.advance(5000); // the first 15 leave the window
    expect(repeat(15, () => guard.recordInvalid("a")).some(Boolean)).toBe(false);
    expect(guard.recordInvalid("a")).toBe(true); // 5 + 16 = 21
  });

  it("keeps a bounded log while a socket floods invalid payloads", () => {
    const clock = new ManualClock();
    const guard = new SocketGuard(clock);
    for (let i = 0; i < 10_000; i++) guard.recordInvalid("a");
    expect(guard.trackedEvents("a")).toBeLessThanOrEqual(LIMITS.socketInvalidPayloads.limit + 1);
    for (let i = 0; i < 10_000; i++) guard.allowInput("a");
    for (let i = 0; i < 10_000; i++) guard.allowLobby("a");
    expect(guard.trackedEvents("a")).toBeLessThanOrEqual(
      LIMITS.socketInvalidPayloads.limit +
        1 +
        LIMITS.socketInputs.limit +
        LIMITS.socketLobbyRequests.limit,
    );
  });

  it("forget resets every limit of one socket and keeps nothing for it", () => {
    const clock = new ManualClock();
    const guard = new SocketGuard(clock);
    repeat(90, () => guard.allowInput("a"));
    repeat(10, () => guard.allowLobby("a"));
    repeat(21, () => guard.recordInvalid("a"));
    guard.allowInput("b");
    guard.forget("a");
    expect(guard.allowInput("a")).toBe(true);
    expect(guard.allowLobby("a")).toBe(true);
    expect(guard.recordInvalid("a")).toBe(false);
    guard.forget("a");
    guard.forget("b");
    expect(guard.trackedSockets()).toBe(0);
  });
});
