import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { ApiErrorSchema } from "@kc/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app";
import { createServices } from "./services";
import { createUnitTestDeps } from "./testing/deps";

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const deps = createUnitTestDeps();
  server = createServer(createApp(deps, createServices(deps)));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
});

function postJson(path: string, text: string): Promise<Response> {
  return fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: baseUrl },
    body: JSON.stringify({ text }),
  });
}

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

  it("accepts a JSON body up to 16 kB (it reaches the 404 handler)", async () => {
    const response = await postJson("/api/nope", "a".repeat(15_000));
    expect(response.status).toBe(404);
  });

  it("rejects a JSON body over 16 kB with 413 payload_too_large", async () => {
    const response = await postJson("/api/nope", "a".repeat(17_000));
    expect(response.status).toBe(413);
    const body: unknown = await response.json();
    expect(ApiErrorSchema.parse(body).error.code).toBe("payload_too_large");
  });

  it("answers an unknown /api path with 404 not_found", async () => {
    const response = await fetch(`${baseUrl}/api/nope`);
    expect(response.status).toBe(404);
    const body: unknown = await response.json();
    expect(ApiErrorSchema.parse(body).error.code).toBe("not_found");
  });
});
