import { afterEach, describe, expect, it } from "vitest";
import { ManualClock } from "../time/manualClock";
import { BackgroundTasks } from "./backgroundTasks";
import type { Logger } from "./logger";

const unhandled: unknown[] = [];
const onUnhandled = (reason: unknown) => unhandled.push(reason);
process.on("unhandledRejection", onUnhandled);
afterEach(() => {
  expect(unhandled).toEqual([]);
});

function setup() {
  const clock = new ManualClock();
  const lines: string[] = [];
  const keep = (msg: string, fields?: Record<string, unknown>) => {
    lines.push(JSON.stringify({ msg, ...fields }));
  };
  const logger: Logger = { info: keep, warn: keep, error: keep };
  return { clock, lines, tasks: new BackgroundTasks("test", clock, logger) };
}

const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

describe("BackgroundTasks", () => {
  it("starts a task only after the caller's synchronous work", async () => {
    const { tasks } = setup();
    const order: string[] = [];
    tasks.run("a", () => {
      order.push("task");
      return Promise.resolve();
    });
    order.push("answer");
    await turn();
    expect(order).toEqual(["answer", "task"]);
    expect(tasks.pendingCount()).toBe(0);
  });

  it("runs one key in order and different keys side by side", async () => {
    const { tasks } = setup();
    const order: string[] = [];
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    tasks.run("a", async () => {
      await gate;
      order.push("a1");
    });
    tasks.run("a", async () => void order.push("a2"));
    tasks.run("b", async () => void order.push("b"));
    await turn();
    expect(order).toEqual(["b"]);
    release();
    await tasks.drain(1000);
    expect(order).toEqual(["b", "a1", "a2"]);
  });

  it("logs a failure by class only, and later tasks of the key still run", async () => {
    const { tasks, lines } = setup();
    let ran = false;
    tasks.run("anna@example.com", () => Promise.reject(new RangeError("anna@example.com 123456")));
    tasks.run("anna@example.com", () => {
      throw new TypeError("thrown at once");
    });
    tasks.run("anna@example.com", async () => void (ran = true));
    await tasks.drain(1000);
    expect(ran).toBe(true);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("RangeError");
    expect(lines[1]).toContain("TypeError");
    expect(lines.join()).not.toContain("anna");
  });

  it("drain waits for the tasks, at most the given time, and leaves no timer", async () => {
    const { tasks, clock } = setup();
    await tasks.drain(1000);
    expect(clock.pendingTimers()).toBe(0);

    tasks.run("a", () => new Promise(() => undefined));
    let drained = false;
    const draining = tasks.drain(1000).then(() => (drained = true));
    await clock.advanceAsync(999);
    await turn();
    expect(drained).toBe(false);
    await clock.advanceAsync(1);
    await draining;
    expect(clock.pendingTimers()).toBe(0);
  });

  it("stop aborts the running task, skips the waiting one, refuses new ones and ends a drain", async () => {
    const { tasks, clock, lines } = setup();
    const events: string[] = [];
    tasks.run(
      "a",
      (signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            events.push("aborted");
            reject(new Error("aborted"));
          });
        }),
    );
    tasks.run("a", async () => void events.push("waiting task ran"));
    await turn();
    const draining = tasks.drain(1000);
    tasks.stop();
    tasks.stop();
    await draining;
    tasks.run("b", async () => void events.push("late task ran"));
    await turn();
    expect(events).toEqual(["aborted"]);
    expect(clock.pendingTimers()).toBe(0);
    expect(lines[0]).toContain('"count":2');
  });
});
