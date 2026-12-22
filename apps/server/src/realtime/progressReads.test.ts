import { describe, expect, it, vi } from "vitest";
import { LIMITS } from "../config/limits";
import type { Room } from "../rooms/Room";
import type { StageProgress } from "../rooms/stages";
import { ManualClock } from "../time/manualClock";
import { silentLogger } from "../util/logger";
import { ProgressReads } from "./progressReads";

const LIMIT = LIMITS.progressReadTimeoutMs;
const DELAYS = LIMITS.progressRetryDelaysMs;
const KNOWN: StageProgress = { bestStars: { "a-stage": 2 }, allOpen: false };
const UNKNOWN: StageProgress = { bestStars: {}, allOpen: false };
const ROOM = {} as Room;

function setup(load: () => Promise<StageProgress>) {
  const clock = new ManualClock();
  const service = { load: vi.fn(load), unknown: UNKNOWN };
  const rooms = { mergeProgress: vi.fn(), recordStars: vi.fn() };
  const reads = new ProgressReads({ service, rooms, clock, logger: silentLogger });
  /** Moves the clock and lets the reads' promises settle. */
  const pass = async (ms: number) => {
    await clock.advanceAsync(ms);
    await new Promise((resolve) => setImmediate(resolve));
  };
  return { clock, service, rooms, reads, pass };
}

const never = () => new Promise<StageProgress>(() => undefined);
const failing = () => Promise.reject(new Error("database down"));

describe("ProgressReads.read", () => {
  it("gives up on a read that never settles at the time limit", async () => {
    const { reads, pass, clock } = setup(never);
    let answer: unknown;
    void reads.read("u").then((a) => (answer = a));
    await pass(LIMIT - 1);
    expect(answer).toBeUndefined();
    await pass(1);
    expect(answer).toEqual({ progress: UNKNOWN, read: false });
    expect(clock.pendingTimers()).toBe(0);
  });

  it("ignores a read that settles after the limit", async () => {
    let finish: (progress: StageProgress) => void = () => undefined;
    const { reads, pass } = setup(() => new Promise((resolve) => (finish = resolve)));
    const answer = reads.read("u");
    await pass(LIMIT);
    finish(KNOWN);
    expect(await answer).toEqual({ progress: UNKNOWN, read: false });
  });

  it("leaves no timer behind a read in time", async () => {
    const { reads, clock } = setup(() => Promise.resolve(KNOWN));
    expect(await reads.read("u")).toEqual({ progress: KNOWN, read: true });
    expect(clock.pendingTimers()).toBe(0);
  });
});

describe("ProgressReads.recordStars", () => {
  it("tells the room the player is in", () => {
    const { reads, rooms } = setup(never);
    reads.recordStars("u", "a-stage", 3);
    expect(rooms.recordStars.mock.calls).toEqual([["u", "a-stage", 3]]);
  });

  it("adds what is saved while the player enters a room to what was read, never lowering it", async () => {
    let finish: (progress: StageProgress) => void = () => undefined;
    const { reads } = setup(() => new Promise((resolve) => (finish = resolve)));
    const entered = reads.whileEntering("u", (read) => read);
    reads.recordStars("u", "a-stage", 1);
    reads.recordStars("u", "b-stage", 1);
    reads.recordStars("u", "b-stage", 3);
    reads.recordStars("somebody-else", "c-stage", 3);
    finish({ bestStars: { "a-stage": 2 }, allOpen: true });
    expect(await entered).toEqual({
      progress: { bestStars: { "a-stage": 2, "b-stage": 3 }, allOpen: true },
      read: true,
    });
  });

  it("adds it to the progress of a player whose read failed too", async () => {
    const { reads } = setup(failing);
    const entered = reads.whileEntering("u", (read) => read);
    reads.recordStars("u", "a-stage", 1);
    expect(await entered).toEqual({
      progress: { bestStars: { "a-stage": 1 }, allOpen: false },
      read: false,
    });
  });

  it("keeps nothing for the next room, whose read finds what was saved", async () => {
    const { reads } = setup(() => Promise.resolve(UNKNOWN));
    const first = reads.whileEntering("u", (read) => read);
    reads.recordStars("u", "a-stage", 1);
    await first;
    expect((await reads.whileEntering("u", (read) => read))?.progress).toEqual(UNKNOWN);
  });
});

describe("ProgressReads.retry", () => {
  it("applies the first read that succeeds and then stops", async () => {
    const { reads, service, rooms, pass, clock } = setup(failing);
    reads.retry("u");
    await pass(DELAYS[0] ?? 0);
    expect(rooms.mergeProgress).not.toHaveBeenCalled();
    service.load.mockImplementation(() => Promise.resolve(KNOWN));
    await pass(DELAYS[1] ?? 0);
    expect(rooms.mergeProgress.mock.calls).toEqual([["u", KNOWN]]);
    await pass(60_000);
    expect(service.load).toHaveBeenCalledTimes(2);
    expect(clock.pendingTimers()).toBe(0);
  });

  it("gives up after the last delay", async () => {
    const { reads, service, pass, clock } = setup(failing);
    reads.retry("u");
    await pass(600_000);
    for (const delay of DELAYS) await pass(delay);
    expect(service.load).toHaveBeenCalledTimes(DELAYS.length);
    expect(clock.pendingTimers()).toBe(0);
  });

  it.each([
    ["the player is removed", (r: ProgressReads) => r.playerRemoved(ROOM, "u")],
    ["the room is closed", (r: ProgressReads) => r.roomClosed(ROOM, "idle", ["u"])],
    ["the server stops", (r: ProgressReads) => r.stop()],
  ])("stops when %s", async (_name, end) => {
    const { reads, service, pass, clock } = setup(failing);
    reads.retry("u");
    end(reads);
    await pass(600_000);
    expect(service.load).not.toHaveBeenCalled();
    expect(clock.pendingTimers()).toBe(0);
  });

  it("applies nothing from a read that was running when the player left", async () => {
    let finish: (progress: StageProgress) => void = () => undefined;
    const { reads, rooms, pass } = setup(() => new Promise((resolve) => (finish = resolve)));
    reads.retry("u");
    await pass(DELAYS[0] ?? 0);
    reads.playerRemoved(ROOM, "u");
    finish(KNOWN);
    await pass(0);
    expect(rooms.mergeProgress).not.toHaveBeenCalled();
  });
});
