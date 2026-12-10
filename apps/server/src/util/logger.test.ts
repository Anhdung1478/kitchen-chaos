import { describe, expect, it } from "vitest";
import { createConsoleLogger, silentLogger } from "./logger";

function capture(includeStack: boolean) {
  const lines: { level: string; line: string }[] = [];
  const logger = createConsoleLogger({
    includeStack,
    sink: (level, line) => lines.push({ level, line }),
  });
  const last = (): Record<string, unknown> =>
    JSON.parse(lines[lines.length - 1]?.line ?? "null") as Record<string, unknown>;
  return { logger, lines, last };
}

describe("createConsoleLogger", () => {
  it("writes level, msg and fields as one JSON line", () => {
    const { logger, lines, last } = capture(true);
    logger.warn("hello", { a: 1 });
    expect(lines[0]?.level).toBe("warn");
    expect(last()).toEqual({ level: "warn", msg: "hello", a: 1 });
  });

  it("lets the real level and msg win over caller fields", () => {
    const { logger, last } = capture(true);
    logger.error("real", { level: "info", msg: "fake" });
    expect(last()).toMatchObject({ level: "error", msg: "real" });
  });

  it("serialises an Error as name, message and stack outside production", () => {
    const { logger, last } = capture(true);
    logger.error("failed", { err: new TypeError("bad") });
    const err = last().err as Record<string, unknown>;
    expect(err.name).toBe("TypeError");
    expect(err.message).toBe("bad");
    expect(typeof err.stack).toBe("string");
  });

  it("leaves the stack out in production", () => {
    const { logger, last } = capture(false);
    logger.error("failed", { err: new Error("bad") });
    expect(last().err).toEqual({ name: "Error", message: "bad" });
  });

  it("does not throw on a circular value", () => {
    const { logger, last } = capture(true);
    const loop: Record<string, unknown> = { name: "loop" };
    loop.self = loop;
    expect(() => logger.info("circ", { loop })).not.toThrow();
    expect(last()).toMatchObject({ msg: "circ", loop: { name: "loop", self: "[Circular]" } });
  });

  it("logs an object referenced twice without a cycle in full", () => {
    const { logger, last } = capture(true);
    const shared = { id: 7 };
    logger.info("twice", { a: shared, b: shared, list: [shared, shared] });
    expect(last()).toMatchObject({
      a: { id: 7 },
      b: { id: 7 },
      list: [{ id: 7 }, { id: 7 }],
    });
  });

  it("replaces only the real cycle when a shared object is also part of one", () => {
    const { logger, last } = capture(true);
    const shared: Record<string, unknown> = { id: 1 };
    const parent: Record<string, unknown> = { shared };
    shared.parent = parent;
    logger.info("mixed", { first: shared, second: shared });
    expect(last()).toMatchObject({
      first: { id: 1, parent: { shared: "[Circular]" } },
      second: { id: 1, parent: { shared: "[Circular]" } },
    });
  });

  it("detects a cycle that runs through a field of an Error", () => {
    const { logger, last } = capture(false);
    const holder: Record<string, unknown> = { id: 1 };
    const err = new Error("boom");
    Object.defineProperty(err, "message", { value: { holder } });
    holder.err = err;
    logger.error("through", { holder });
    expect(last()).toMatchObject({
      msg: "through",
      holder: { id: 1, err: { name: "Error", message: { holder: "[Circular]" } } },
    });
  });

  it("detects a cycle that leads back to the Error itself", () => {
    const { logger, last } = capture(false);
    const err = new Error("boom");
    Object.defineProperty(err, "message", { value: { err } });
    logger.error("self", { err });
    expect(last()).toMatchObject({
      msg: "self",
      err: { name: "Error", message: { err: "[Circular]" } },
    });
  });

  it("logs the same Error twice in full when there is no cycle", () => {
    const { logger, last } = capture(false);
    const err = new Error("again");
    logger.error("twice", { a: err, b: { err } });
    expect(last()).toMatchObject({
      a: { name: "Error", message: "again" },
      b: { err: { name: "Error", message: "again" } },
    });
  });

  it("does not throw on a BigInt value", () => {
    const { logger, last } = capture(true);
    expect(() => logger.info("big", { n: 10n })).not.toThrow();
    expect(last()).toMatchObject({ msg: "big", n: "10" });
  });
});

describe("silentLogger", () => {
  it("does nothing", () => {
    expect(() => silentLogger.error("x", { a: 1 })).not.toThrow();
  });
});
