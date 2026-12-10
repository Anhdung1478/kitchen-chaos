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
