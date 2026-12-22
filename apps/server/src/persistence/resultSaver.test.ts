import type { MatchResult } from "@kc/shared";
import { describe, expect, it, vi } from "vitest";
import type { MatchEndedInfo } from "../match/MatchCoordinator";
import { ManualClock } from "../time/manualClock";
import type { Logger } from "../util/logger";
import {
  InvalidMatchResultError,
  type MatchResultService,
  type SaveOutcome,
} from "./matchResultService";
import { ResultSaver } from "./resultSaver";

/** Lets the promise chains of the saver run (the manual clock flushes only after a timer). */
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

const OUTCOME: SaveOutcome = { status: "saved", personalBests: {}, openedStages: {} };

function info(matchId: string, roomCode = "ABCD"): MatchEndedInfo {
  const result = { matchId, players: [] } as unknown as MatchResult;
  return { roomCode, result, startedAt: new Date(1000), endedAt: new Date(2000) };
}

type SaveFn = MatchResultService["save"];
const fakeSave = () => vi.fn<SaveFn>();

function setup(save: ReturnType<typeof fakeSave>) {
  const clock = new ManualClock();
  const logger: Logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const notify = vi.fn();
  const saver = new ResultSaver({ service: { save }, clock, logger, notify });
  return { clock, logger, notify, saver };
}

const failing = (n: number) => {
  const save = fakeSave();
  for (let i = 0; i < n; i++) save.mockRejectedValueOnce(new Error("secret query argument"));
  save.mockResolvedValue(OUTCOME);
  return save;
};

describe("ResultSaver", () => {
  it("saves once and notifies once", async () => {
    const save = fakeSave().mockResolvedValue(OUTCOME);
    const { saver, notify, clock } = setup(save);
    const one = info("m1");
    saver.enqueue(one);
    await flush();
    await clock.advanceAsync(0);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(one.result, one.startedAt, one.endedAt);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(one, OUTCOME);
    expect(saver.outcomeFor("m1")).toEqual(OUTCOME);
    expect(saver.pendingCount()).toBe(0);
    expect(clock.pendingTimers()).toBe(0);
  });

  it("retries a failure after 1 s and 2 s with the same result object, and notifies after the third call", async () => {
    const save = failing(2);
    const { saver, notify, clock } = setup(save);
    const one = info("m1");
    saver.enqueue(one);
    await flush();
    await clock.advanceAsync(0);
    expect(save).toHaveBeenCalledTimes(1);
    expect(saver.outcomeFor("m1")).toBeUndefined();
    expect(saver.pendingCount()).toBe(1);
    await clock.advanceAsync(999);
    expect(save).toHaveBeenCalledTimes(1);
    await clock.advanceAsync(1);
    expect(save).toHaveBeenCalledTimes(2);
    await clock.advanceAsync(2000);
    expect(save).toHaveBeenCalledTimes(3);
    expect(notify).toHaveBeenCalledTimes(1);
    for (const call of save.mock.calls) expect(call[0]).toBe(one.result);
  });

  it("gives up after the fifth retry: six calls at 0, 1, 3, 7, 15 and 31 s, no notify, one error, no message logged", async () => {
    const save = fakeSave();
    const { saver, notify, clock, logger } = setup(save);
    const times: number[] = [];
    save.mockImplementation(() => {
      times.push(clock.now());
      return Promise.reject(new Error("secret query argument"));
    });
    const start = clock.now();
    saver.enqueue(info("m1"));
    await flush();
    await clock.advanceAsync(60_000);
    expect(times.map((t) => (t - start) / 1000)).toEqual([0, 1, 3, 7, 15, 31]);
    expect(notify).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ matchId: "m1" }),
    );
    expect(JSON.stringify(vi.mocked(logger.warn).mock.calls)).not.toContain("secret");
    expect(JSON.stringify(vi.mocked(logger.error).mock.calls)).not.toContain("secret");
    expect(saver.pendingCount()).toBe(0);
    expect(saver.outcomeFor("m1")).toBeUndefined();
    expect(clock.pendingTimers()).toBe(0);
  });

  it("ignores the same match enqueued twice, also while it is waiting for a retry", async () => {
    const save = failing(1);
    const { saver, clock, notify } = setup(save);
    saver.enqueue(info("m1"));
    saver.enqueue(info("m1"));
    await flush();
    await clock.advanceAsync(0);
    saver.enqueue(info("m1"));
    await flush();
    await clock.advanceAsync(1000);
    expect(save).toHaveBeenCalledTimes(2);
    saver.enqueue(info("m1"));
    await flush();
    await clock.advanceAsync(0);
    expect(save).toHaveBeenCalledTimes(2);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("does not retry an invalid result and logs its class only", async () => {
    const save = fakeSave().mockRejectedValue(new InvalidMatchResultError("secret"));
    const { saver, clock, logger, notify } = setup(save);
    saver.enqueue(info("m1"));
    await flush();
    await clock.advanceAsync(60_000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(notify).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ matchId: "m1", errorClass: "InvalidMatchResultError" }),
    );
    expect(JSON.stringify(vi.mocked(logger.error).mock.calls)).not.toContain("secret");
    expect(saver.pendingCount()).toBe(0);
  });

  it("keeps one save in flight per room and saves a room's matches in play order", async () => {
    const save = failing(1);
    const { saver, clock, notify } = setup(save);
    saver.enqueue(info("m1", "ROOM"));
    saver.enqueue(info("m2", "ROOM"));
    saver.enqueue(info("o1", "OTHR"));
    await flush();
    await clock.advanceAsync(0);
    expect(save.mock.calls.map((c) => (c[0] as MatchResult).matchId)).toEqual(["m1", "o1"]);
    expect(saver.pendingCount()).toBe(2);
    await clock.advanceAsync(1000);
    await clock.advanceAsync(0);
    expect(save.mock.calls.map((c) => (c[0] as MatchResult).matchId)).toEqual([
      "m1",
      "o1",
      "m1",
      "m2",
    ]);
    expect(notify).toHaveBeenCalledTimes(3);
    expect(saver.pendingCount()).toBe(0);
  });

  it("does not stop a room's queue because one match gave up", async () => {
    const save = fakeSave().mockRejectedValueOnce(new InvalidMatchResultError("x"));
    save.mockResolvedValue(OUTCOME);
    const { saver, clock, notify } = setup(save);
    saver.enqueue(info("m1"));
    saver.enqueue(info("m2"));
    await flush();
    await clock.advanceAsync(10);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(saver.outcomeFor("m2")).toEqual(OUTCOME);
  });

  it("survives a throwing notify", async () => {
    const save = fakeSave().mockResolvedValue(OUTCOME);
    const { saver, clock, notify, logger } = setup(save);
    notify.mockImplementation(() => {
      throw new Error("boom");
    });
    saver.enqueue(info("m1"));
    await flush();
    await clock.advanceAsync(0);
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(saver.outcomeFor("m1")).toEqual(OUTCOME);
  });

  it("stop() during a pending retry cancels it: no further call, no timer", async () => {
    const save = failing(3);
    const { saver, clock, notify } = setup(save);
    saver.enqueue(info("m1"));
    await flush();
    await clock.advanceAsync(0);
    expect(clock.pendingTimers()).toBe(1);
    saver.stop();
    expect(clock.pendingTimers()).toBe(0);
    await clock.advanceAsync(60_000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(notify).not.toHaveBeenCalled();
    saver.enqueue(info("m2"));
    await flush();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("stop() while a save is in flight: no notify, no later call, the drop is logged once", async () => {
    let finish: (outcome: SaveOutcome) => void = () => undefined;
    const save = fakeSave();
    save.mockImplementation(() => new Promise<SaveOutcome>((resolve) => (finish = resolve)));
    const { saver, notify, logger, clock } = setup(save);
    saver.enqueue(info("m1"));
    await flush();
    saver.stop();
    expect(logger.warn).not.toHaveBeenCalled();
    finish(OUTCOME);
    await flush();
    expect(notify).not.toHaveBeenCalled();
    expect(saver.outcomeFor("m1")).toBeUndefined();
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(expect.any(String), { matchId: "m1" });
    await clock.advanceAsync(60_000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("stop() logs each abandoned job once: the one awaiting a retry and those waiting behind it", async () => {
    const save = failing(5);
    const { saver, logger } = setup(save);
    saver.enqueue(info("m1", "ROOM"));
    saver.enqueue(info("m2", "ROOM"));
    saver.enqueue(info("m3", "ROOM"));
    await flush();
    saver.stop();
    const ids = vi.mocked(logger.warn).mock.calls.map((c) => (c[1] as { matchId: string }).matchId);
    expect([...ids].sort()).toEqual(expect.arrayContaining(["m2", "m3"]));
    expect(ids.filter((id) => id === "m1")).toHaveLength(2);
    saver.stop();
    expect(vi.mocked(logger.warn).mock.calls).toHaveLength(ids.length);
  });

  it("drain resolves at once on an idle saver", async () => {
    const { saver, clock } = setup(fakeSave());
    await saver.drain(10_000);
    expect(clock.pendingTimers()).toBe(0);
  });

  it("drain resolves when the queue empties, leaving no timer", async () => {
    const save = failing(1);
    const { saver, clock } = setup(save);
    saver.enqueue(info("m1"));
    await flush();
    let drained = false;
    void saver.drain(30_000).then(() => (drained = true));
    await flush();
    expect(drained).toBe(false);
    await clock.advanceAsync(1000);
    await flush();
    expect(drained).toBe(true);
    expect(save).toHaveBeenCalledTimes(2);
    expect(clock.pendingTimers()).toBe(0);
  });

  it("drain resolves at its timeout when the database stays down, and retries go on", async () => {
    const save = fakeSave();
    save.mockRejectedValue(new Error("down"));
    const { saver, clock } = setup(save);
    saver.enqueue(info("m1"));
    await flush();
    let drained = false;
    void saver.drain(5000).then(() => (drained = true));
    await clock.advanceAsync(4999);
    await flush();
    expect(drained).toBe(false);
    await clock.advanceAsync(1);
    await flush();
    expect(drained).toBe(true);
    expect(saver.pendingCount()).toBe(1);
    expect(save.mock.calls.length).toBeGreaterThan(2);
    saver.stop();
  });
});
