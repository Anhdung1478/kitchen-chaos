import { once } from "node:events";
import type { AddressInfo } from "node:net";
import express from "express";
import request from "supertest";
import { ApiErrorSchema } from "@kc/shared";
import { describe, expect, it } from "vitest";
import type { AppConfig } from "../config/env";
import { createErrorHandler } from "../http/errors";
import { silentLogger } from "../util/logger";
import { createSameOriginMiddleware, isAllowedOrigin, type OriginCheckInput } from "./origin";

function check(overrides: Partial<OriginCheckInput>): boolean {
  return isAllowedOrigin({
    origin: undefined,
    host: undefined,
    forwardedHost: undefined,
    trustProxyHops: 0,
    extraOrigins: [],
    ...overrides,
  });
}

describe("isAllowedOrigin", () => {
  it("accepts an origin that matches the host with its port", () => {
    expect(check({ origin: "http://127.0.0.1:122", host: "127.0.0.1:122" })).toBe(true);
  });

  it("rejects a foreign origin", () => {
    expect(check({ origin: "https://evil.example", host: "127.0.0.1:122" })).toBe(false);
  });

  it("rejects a missing origin and the literal null", () => {
    expect(check({ origin: undefined, host: "game.example" })).toBe(false);
    expect(check({ origin: "null", host: "game.example" })).toBe(false);
    expect(check({ origin: "", host: "game.example" })).toBe(false);
  });

  it("never lets the literal null in, not even through extraOrigins", () => {
    expect(check({ origin: "null", host: "null", extraOrigins: ["null"] })).toBe(false);
  });

  it("elides the default port for the origin's scheme", () => {
    expect(check({ origin: "https://game.example", host: "game.example:443" })).toBe(true);
    expect(check({ origin: "https://game.example:443", host: "game.example" })).toBe(true);
    expect(check({ origin: "https://example.com:443", host: "example.com" })).toBe(true);
    expect(check({ origin: "https://example.com:443", host: "example.com:443" })).toBe(true);
    expect(check({ origin: "http://game.example", host: "game.example:80" })).toBe(true);
    expect(check({ origin: "http://game.example:80", host: "game.example" })).toBe(true);
  });

  it("does not treat the other scheme's default port as the default", () => {
    expect(check({ origin: "http://game.example", host: "game.example:443" })).toBe(false);
    expect(check({ origin: "https://game.example", host: "game.example:80" })).toBe(false);
  });

  it("rejects a different port", () => {
    expect(check({ origin: "http://127.0.0.1:123", host: "127.0.0.1:122" })).toBe(false);
    expect(check({ origin: "https://example.com:8443", host: "example.com" })).toBe(false);
    expect(check({ origin: "https://example.com", host: "example.com:8443" })).toBe(false);
  });

  it("does not compare the scheme with the server's own scheme", () => {
    // A tunnel terminates TLS in front of a plain HTTP server: https origin, http host.
    expect(check({ origin: "https://game.example", host: "game.example" })).toBe(true);
    // Different schemes with the same host and the same explicit port are the same host.
    expect(check({ origin: "http://game.example:8080", host: "game.example:8080" })).toBe(true);
  });

  it("ignores the case of the host", () => {
    expect(check({ origin: "http://GAME.example", host: "game.example" })).toBe(true);
    expect(check({ origin: "http://game.example", host: "GAME.EXAMPLE" })).toBe(true);
  });

  it("does not equate a trailing-dot host with the host without it", () => {
    expect(check({ origin: "https://example.com.", host: "example.com" })).toBe(false);
    expect(check({ origin: "https://example.com", host: "example.com." })).toBe(false);
    expect(check({ origin: "https://example.com.", host: "example.com." })).toBe(true);
  });

  it("rejects an origin that carries a path, query, fragment or credentials", () => {
    expect(check({ origin: "https://example.com/path", host: "example.com" })).toBe(false);
    expect(check({ origin: "https://example.com/?a=1", host: "example.com" })).toBe(false);
    expect(check({ origin: "https://example.com/#x", host: "example.com" })).toBe(false);
    expect(check({ origin: "https://user:pw@example.com", host: "example.com" })).toBe(false);
  });

  it("compares hosts exactly, never by prefix or suffix", () => {
    expect(check({ origin: "https://game.example.evil.com", host: "game.example" })).toBe(false);
    expect(check({ origin: "https://evilgame.example", host: "game.example" })).toBe(false);
    expect(check({ origin: "https://game.example", host: "game.example.evil.com" })).toBe(false);
    expect(check({ origin: "https://game.example:1", host: "game.example:12" })).toBe(false);
  });

  it("rejects origins that are not http or https, or do not parse", () => {
    expect(check({ origin: "javascript:alert(1)", host: "alert(1)" })).toBe(false);
    expect(check({ origin: "file:///etc/passwd", host: "" })).toBe(false);
    expect(check({ origin: "ftp://game.example", host: "game.example" })).toBe(false);
    expect(check({ origin: "game.example", host: "game.example" })).toBe(false);
    expect(check({ origin: "not a url", host: "game.example" })).toBe(false);
  });

  it("rejects when there is no expected host", () => {
    expect(check({ origin: "https://game.example", host: undefined })).toBe(false);
    expect(check({ origin: "https://game.example", host: "" })).toBe(false);
  });

  it("rejects a malformed Host header instead of guessing", () => {
    expect(check({ origin: "https://game.example", host: "game.example/evil" })).toBe(false);
    expect(check({ origin: "https://game.example", host: "evil@game.example" })).toBe(false);
    expect(check({ origin: "https://game.example", host: "game.example:abc" })).toBe(false);
    expect(check({ origin: "https://game.example", host: "game.example:99999" })).toBe(false);
    expect(check({ origin: "https://game.example", host: "game example" })).toBe(false);
  });

  it("handles IPv6 hosts", () => {
    expect(check({ origin: "http://[::1]:122", host: "[::1]:122" })).toBe(true);
    expect(check({ origin: "http://[::1]:122", host: "[::1]:123" })).toBe(false);
  });

  describe("behind a trusted proxy", () => {
    const tunnel = {
      origin: "https://abc.trycloudflare.com",
      host: "localhost:3000",
      forwardedHost: "abc.trycloudflare.com",
    };

    it("uses X-Forwarded-Host only when trustProxyHops is above 0", () => {
      expect(check({ ...tunnel, trustProxyHops: 1 })).toBe(true);
      expect(check({ ...tunnel, trustProxyHops: 0 })).toBe(false);
    });

    it("uses the first value of a comma-separated list", () => {
      const base = { origin: "https://a.example", host: "localhost:3000", trustProxyHops: 1 };
      expect(check({ ...base, forwardedHost: "a.example, b.example" })).toBe(true);
      expect(check({ ...base, forwardedHost: "b.example, a.example" })).toBe(false);
    });

    it("falls back to Host when the header is absent or empty", () => {
      expect(
        check({ origin: "http://localhost:3000", host: "localhost:3000", trustProxyHops: 1 }),
      ).toBe(true);
      expect(
        check({
          origin: "http://localhost:3000",
          host: "localhost:3000",
          forwardedHost: " ",
          trustProxyHops: 1,
        }),
      ).toBe(true);
    });

    it("does not also accept the Host header when a forwarded host is present", () => {
      expect(
        check({
          origin: "http://localhost:3000",
          host: "localhost:3000",
          forwardedHost: "abc.trycloudflare.com",
          trustProxyHops: 1,
        }),
      ).toBe(false);
    });
  });

  describe("extraOrigins", () => {
    it("allows a listed origin whatever the host", () => {
      expect(
        check({
          origin: "http://localhost:5173",
          host: "localhost:3000",
          extraOrigins: ["http://localhost:5173"],
        }),
      ).toBe(true);
    });

    it("compares normalised origins, not prefixes", () => {
      const extraOrigins = ["https://web.example"];
      expect(check({ origin: "https://web.example:443", host: "x", extraOrigins })).toBe(true);
      expect(check({ origin: "https://WEB.example", host: "x", extraOrigins })).toBe(true);
      expect(check({ origin: "https://web.example.evil.com", host: "x", extraOrigins })).toBe(
        false,
      );
      expect(check({ origin: "http://web.example", host: "x", extraOrigins })).toBe(false);
      expect(check({ origin: "https://web.example:444", host: "x", extraOrigins })).toBe(false);
      expect(check({ origin: "https://web.example/path", host: "x", extraOrigins })).toBe(false);
    });
  });
});

const CONFIG: AppConfig = {
  nodeEnv: "test",
  port: 0,
  databaseUrl: "postgresql://unused",
  trustProxyHops: 0,
  extraOrigins: ["http://localhost:5173"],
  cookieSecure: false,
  testMatchSeconds: null,
  webDistDir: null,
  unlockAllStages: false,
  mail: null,
};

function appWith(config: AppConfig): express.Express {
  const app = express();
  if (config.trustProxyHops > 0) app.set("trust proxy", config.trustProxyHops);
  app.use(createSameOriginMiddleware(config));
  app.all("/ok", (_req, res) => {
    res.json({ reached: true });
  });
  app.use(createErrorHandler(silentLogger));
  return app;
}

describe("createSameOriginMiddleware", () => {
  const app = appWith(CONFIG);

  function expectForbidden(res: request.Response): void {
    expect(res.status).toBe(403);
    expect(ApiErrorSchema.parse(res.body).error.code).toBe("forbidden_origin");
  }

  it("rejects a POST with a foreign Origin", async () => {
    expectForbidden(await request(app).post("/ok").set("Origin", "https://evil.example"));
  });

  it("rejects a POST without an Origin", async () => {
    expectForbidden(await request(app).post("/ok"));
  });

  it("rejects a POST with Origin: null", async () => {
    expectForbidden(await request(app).post("/ok").set("Origin", "null"));
  });

  it("rejects every state-changing method without a valid Origin", async () => {
    expectForbidden(await request(app).put("/ok"));
    expectForbidden(await request(app).patch("/ok"));
    expectForbidden(await request(app).delete("/ok"));
    expectForbidden(await request(app).post("/anything/else"));
  });

  it("lets a POST through when the Origin matches the Host", async () => {
    const server = app.listen(0, "127.0.0.1");
    try {
      await once(server, "listening");
      const { port } = server.address() as AddressInfo;
      const res = await request(server).post("/ok").set("Origin", `http://127.0.0.1:${port}`);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ reached: true });
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("lets a POST through from a listed extra origin", async () => {
    const res = await request(app).post("/ok").set("Origin", "http://localhost:5173");
    expect(res.status).toBe(200);
  });

  it("passes GET, HEAD and OPTIONS without an Origin", async () => {
    expect((await request(app).get("/ok")).status).toBe(200);
    expect((await request(app).head("/ok")).status).toBe(200);
    expect((await request(app).options("/ok")).status).toBe(200);
  });

  it("uses X-Forwarded-Host only when proxies are trusted", async () => {
    const forwarded = {
      Origin: "https://abc.trycloudflare.com",
      "X-Forwarded-Host": "abc.trycloudflare.com",
    };
    const trusting = appWith({ ...CONFIG, trustProxyHops: 1, extraOrigins: [] });
    const plain = appWith({ ...CONFIG, extraOrigins: [] });
    expect((await request(trusting).post("/ok").set(forwarded)).status).toBe(200);
    expectForbidden(await request(plain).post("/ok").set(forwarded));
  });
});
