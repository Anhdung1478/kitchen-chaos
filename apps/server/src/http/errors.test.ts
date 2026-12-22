import express from "express";
import request from "supertest";
import { ApiErrorSchema } from "@kc/shared";
import { describe, expect, it } from "vitest";
import type { Logger } from "../util/logger";
import { ApiError, createErrorHandler, notFound, parseOrThrow } from "./errors";
import { z } from "zod";

interface LogEntry {
  level: string;
  msg: string;
  fields: Record<string, unknown> | undefined;
}

function recordingLogger(): { logger: Logger; entries: LogEntry[] } {
  const entries: LogEntry[] = [];
  const log = (level: string) => (msg: string, fields?: Record<string, unknown>) => {
    entries.push({ level, msg, fields });
  };
  return {
    logger: { info: log("info"), warn: log("warn"), error: log("error") },
    entries,
  };
}

function appThrowing(error: unknown, logger: Logger): express.Express {
  const app = express();
  app.use(express.json({ limit: "1kb" }));
  app.post("/boom", () => {
    throw error;
  });
  app.use("/api", notFound);
  app.use(createErrorHandler(logger));
  return app;
}

describe("createErrorHandler", () => {
  it("answers an ApiError with its status and the shared error body", async () => {
    const { logger } = recordingLogger();
    const error = new ApiError(409, "username_taken", undefined, { username: "username_taken" });
    const res = await request(appThrowing(error, logger)).post("/boom");
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      error: {
        code: "username_taken",
        message: error.message,
        fields: { username: "username_taken" },
      },
    });
    expect(error.message.length).toBeGreaterThan(0);
    expect(ApiErrorSchema.safeParse(res.body).success).toBe(true);
  });

  it("omits fields when there are none", async () => {
    const { logger } = recordingLogger();
    const res = await request(
      appThrowing(new ApiError(401, "unauthorized", "Sign in first."), logger),
    ).post("/boom");
    expect(res.body).toEqual({ error: { code: "unauthorized", message: "Sign in first." } });
  });

  it("uses a fixed English message per code", () => {
    expect(new ApiError(401, "invalid_credentials").message).toBe(
      "Wrong username, email or password.",
    );
  });

  it("rounds retryAfterMs up to whole seconds in Retry-After", async () => {
    const { logger } = recordingLogger();
    const error = new ApiError(429, "too_many_attempts", undefined, undefined, 1500);
    const res = await request(appThrowing(error, logger)).post("/boom");
    expect(res.status).toBe(429);
    expect(res.headers["retry-after"]).toBe("2");
    expect(ApiErrorSchema.safeParse(res.body).success).toBe(true);
  });

  it("never sends Retry-After as zero or negative", async () => {
    const { logger } = recordingLogger();
    for (const ms of [0, 1, -500, 999, Number.NaN]) {
      const error = new ApiError(429, "too_many_attempts", undefined, undefined, ms);
      const res = await request(appThrowing(error, logger)).post("/boom");
      expect(res.headers["retry-after"]).toBe("1");
    }
    const exact = new ApiError(429, "too_many_attempts", undefined, undefined, 3000);
    expect((await request(appThrowing(exact, logger)).post("/boom")).headers["retry-after"]).toBe(
      "3",
    );
  });

  it("hides the detail of an unexpected error and logs only method and path", async () => {
    const { logger, entries } = recordingLogger();
    const res = await request(appThrowing(new Error("secret detail"), logger))
      .post("/boom?token=abc")
      .set("Authorization", "Bearer hunter2")
      .send({ password: "hunter2-body" });
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain("secret detail");
    expect(res.body).toEqual({ error: { code: "internal_error", message: "Internal error" } });
    expect(ApiErrorSchema.safeParse(res.body).success).toBe(true);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.level).toBe("error");
    expect(entries[0]?.fields).toMatchObject({ method: "POST", path: "/boom" });
    const logged = JSON.stringify(entries);
    expect(logged).not.toContain("hunter2");
    expect(logged).not.toContain("token=abc");
  });

  it("answers an oversized body with 413 payload_too_large", async () => {
    const { logger } = recordingLogger();
    const res = await request(appThrowing(new Error("unused"), logger))
      .post("/boom")
      .send({ text: "a".repeat(2000) });
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe("payload_too_large");
    expect(ApiErrorSchema.safeParse(res.body).success).toBe(true);
  });

  it("answers malformed JSON with 400 validation", async () => {
    const { logger } = recordingLogger();
    const res = await request(appThrowing(new Error("unused"), logger))
      .post("/boom")
      .set("Content-Type", "application/json")
      .send("{not json");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("validation");
    expect(ApiErrorSchema.safeParse(res.body).success).toBe(true);
  });

  it("answers another 4xx body-parser error with its status and validation, without logging it", async () => {
    const { logger, entries } = recordingLogger();
    const res = await request(appThrowing(new Error("unused"), logger))
      .post("/boom")
      .set("Content-Type", "application/json")
      .set("Content-Encoding", "unknown-coding")
      .send("{}");
    expect(res.status).toBe(415);
    expect(res.body.error.code).toBe("validation");
    expect(ApiErrorSchema.safeParse(res.body).success).toBe(true);
    expect(entries).toHaveLength(0);
  });

  it("answers a corrupt compressed body with 400 validation, without logging it", async () => {
    const { logger, entries } = recordingLogger();
    const res = await request(appThrowing(new Error("unused"), logger))
      .post("/boom")
      .set("Content-Type", "application/json")
      .set("Content-Encoding", "gzip")
      .send("{}");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("validation");
    expect(entries).toHaveLength(0);
  });

  it("still logs a non-body-parser error that merely has a 4xx status", async () => {
    const { logger, entries } = recordingLogger();
    const odd = Object.assign(new Error("x"), { status: 400 });
    const res = await request(appThrowing(odd, logger)).post("/boom");
    expect(res.status).toBe(500);
    expect(entries).toHaveLength(1);
  });

  it.each([404.5, Number.NaN, Number.POSITIVE_INFINITY, 399, 600, "400"])(
    "answers a library error whose status is %s with 500 internal_error",
    async (status) => {
      const { logger, entries } = recordingLogger();
      const odd = Object.assign(new Error("x"), { expose: true, status });
      const res = await request(appThrowing(odd, logger)).post("/boom");
      expect(res.status).toBe(500);
      expect(res.body.error.code).toBe("internal_error");
      expect(entries).toHaveLength(1);
    },
  );

  it("notFound answers 404 not_found", async () => {
    const { logger } = recordingLogger();
    const res = await request(appThrowing(new Error("unused"), logger)).get("/api/nope");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("not_found");
    expect(ApiErrorSchema.safeParse(res.body).success).toBe(true);
  });
});

describe("parseOrThrow", () => {
  const schema = z.object({ name: z.string().min(1) });

  it("returns the parsed value", () => {
    expect(parseOrThrow(schema, { name: "x" })).toEqual({ name: "x" });
  });

  it("throws a 400 validation ApiError with field codes", () => {
    try {
      parseOrThrow(schema, { name: 5 });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({ status: 400, code: "validation", fields: { name: "invalid" } });
    }
  });

  it.each(["\u0000", "\u0007", "\t", "\u007f", "\u0085"])(
    "refuses the control character %j in any text the schema lets through",
    (character) => {
      const nested = z.object({ name: z.string().trim(), more: z.object({ list: z.any() }) });
      const fails = (value: unknown, fields: object) => {
        expect(() => parseOrThrow(nested, value)).toThrow(
          expect.objectContaining({ status: 400, code: "validation", fields }) as Error,
        );
      };
      const text = `a${character}b`;
      fails({ name: text, more: { list: [] } }, { name: "invalid_chars" });
      fails({ name: "a", more: { list: ["x", { y: text }] } }, { more: "invalid_chars" });
      fails({ name: text, more: { list: text } }, { name: "invalid_chars", more: "invalid_chars" });
    },
  );

  it("checks the text as the schema leaves it, and not a field named in anyText", () => {
    const trimmed = z.object({ name: z.string().trim(), secret: z.string() });
    const value = { name: "\tx\n", secret: "a\tb" };
    expect(parseOrThrow(trimmed, value, { anyText: ["secret"] })).toEqual({
      name: "x",
      secret: "a\tb",
    });
    expect(() => parseOrThrow(trimmed, value)).toThrow(ApiError);
  });

  it("leaves accents, emoji and invisible marks alone", () => {
    const name = "Đầu bếp \u200d👨\u200d🍳";
    expect(parseOrThrow(schema, { name })).toEqual({ name });
  });
});
