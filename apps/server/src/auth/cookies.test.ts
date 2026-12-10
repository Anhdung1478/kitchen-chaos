import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import type { AppConfig } from "../config/env";
import { createUnitTestDeps } from "../testing/deps";
import { clearSessionCookie, readSessionToken, setSessionCookie } from "./cookies";

const TOKEN = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ";

function config(cookieSecure: boolean): AppConfig {
  return { ...createUnitTestDeps().config, cookieSecure };
}

async function setCookieHeader(
  write: (res: express.Response) => void,
): Promise<string | undefined> {
  const app = express();
  app.get("/", (_req, res) => {
    write(res);
    res.status(204).end();
  });
  const res = await request(app).get("/");
  const header: unknown = res.headers["set-cookie"];
  if (!Array.isArray(header)) return undefined;
  expect(header).toHaveLength(1);
  const [first] = header as unknown[];
  return typeof first === "string" ? first : undefined;
}

function attributes(header: string | undefined): string[] {
  return (header ?? "").split(";").map((part) => part.trim());
}

describe("readSessionToken", () => {
  it("returns the kc_session value among other cookies", () => {
    expect(readSessionToken("a=1; kc_session=tok")).toBe("tok");
  });

  it("returns undefined without a header or without the cookie", () => {
    expect(readSessionToken(undefined)).toBeUndefined();
    expect(readSessionToken("")).toBeUndefined();
    expect(readSessionToken("a=1; other=2")).toBeUndefined();
  });
});

describe("setSessionCookie", () => {
  it("sets kc_session HttpOnly, SameSite=Lax, Path=/, Max-Age=1209600 and no Secure by default", async () => {
    const header = await setCookieHeader((res) => {
      setSessionCookie(res, TOKEN, config(false));
    });
    const parts = attributes(header);
    expect(parts[0]).toBe(`kc_session=${TOKEN}`);
    expect(parts).toContain("HttpOnly");
    expect(parts).toContain("SameSite=Lax");
    expect(parts).toContain("Path=/");
    expect(parts).toContain("Max-Age=1209600");
    expect(parts).not.toContain("Secure");
  });

  it("adds Secure only when cookieSecure is set", async () => {
    const header = await setCookieHeader((res) => {
      setSessionCookie(res, TOKEN, config(true));
    });
    expect(attributes(header)).toContain("Secure");
  });
});

describe("clearSessionCookie", () => {
  it("sends an empty kc_session with Max-Age=0 and the same attributes", async () => {
    const header = await setCookieHeader((res) => {
      clearSessionCookie(res, config(true));
    });
    const parts = attributes(header);
    expect(parts[0]).toBe("kc_session=");
    expect(parts).toContain("Max-Age=0");
    expect(parts).toContain("HttpOnly");
    expect(parts).toContain("SameSite=Lax");
    expect(parts).toContain("Path=/");
    expect(parts).toContain("Secure");
  });

  it("leaves Secure out when cookieSecure is not set", async () => {
    const header = await setCookieHeader((res) => {
      clearSessionCookie(res, config(false));
    });
    expect(attributes(header)).not.toContain("Secure");
  });
});

describe("Cache-Control", () => {
  it("marks a response that sets or clears the session cookie no-store", async () => {
    for (const write of [
      (res: express.Response) => {
        setSessionCookie(res, TOKEN, config(false));
      },
      (res: express.Response) => {
        clearSessionCookie(res, config(false));
      },
    ]) {
      const app = express();
      app.get("/", (_req, res) => {
        write(res);
        res.status(204).end();
      });
      const res = await request(app).get("/");
      expect(res.headers["cache-control"]).toBe("no-store");
    }
  });
});
