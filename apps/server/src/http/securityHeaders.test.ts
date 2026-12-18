import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { securityHeaders } from "./securityHeaders";

function app() {
  const result = express();
  result.use(securityHeaders());
  result.get("/", (_req, res) => {
    res.send("ok");
  });
  return result;
}

function directives(header: string | undefined): Map<string, string> {
  const map = new Map<string, string>();
  for (const part of (header ?? "").split(";")) {
    const [name, ...values] = part.trim().split(/\s+/);
    if (name !== undefined && name !== "") map.set(name, values.join(" "));
  }
  return map;
}

describe("securityHeaders", () => {
  it("sends the game's content security policy", async () => {
    const response = await request(app()).get("/");
    const csp = directives(response.headers["content-security-policy"]);
    expect(Object.fromEntries(csp)).toEqual({
      "default-src": "'self'",
      "base-uri": "'self'",
      "connect-src": "'self'",
      "font-src": "'self' data:",
      "form-action": "'self'",
      "frame-ancestors": "'none'",
      "img-src": "'self' data:",
      "object-src": "'none'",
      "script-src": "'self'",
      "script-src-attr": "'none'",
      "style-src": "'self'",
      "worker-src": "'none'",
      "upgrade-insecure-requests": "",
    });
  });

  it("keeps helmet's other headers", async () => {
    const response = await request(app()).get("/");
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["x-frame-options"]).toBe("DENY");
    expect(response.headers["strict-transport-security"]).toBe("max-age=31536000");
    expect(response.headers["cross-origin-opener-policy"]).toBe("same-origin");
    expect(response.headers["x-powered-by"]).toBeUndefined();
  });
});
