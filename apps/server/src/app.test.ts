import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app";

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const app = createApp();
  app.post("/api/test-echo", (req, res) => {
    res.json({ received: req.body as unknown });
  });
  server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
});

describe("createApp", () => {
  it("GET /api/health returns 200 { ok: true }", async () => {
    const response = await fetch(`${baseUrl}/api/health`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/application\/json/);
    expect(await response.json()).toEqual({ ok: true });
  });

  it("sets helmet security headers", async () => {
    const response = await fetch(`${baseUrl}/api/health`);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("x-powered-by")).toBeNull();
  });

  it("parses a JSON body up to 16 kB", async () => {
    const response = await fetch(`${baseUrl}/api/test-echo`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "a".repeat(15_000) }),
    });
    expect(response.status).toBe(200);
    expect(((await response.json()) as { received: { text: string } }).received.text).toHaveLength(
      15_000,
    );
  });

  it("rejects a JSON body over 16 kB with 413", async () => {
    const response = await fetch(`${baseUrl}/api/test-echo`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "a".repeat(17_000) }),
    });
    expect(response.status).toBe(413);
  });
});
