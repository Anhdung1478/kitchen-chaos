import { ApiErrorSchema } from "../../packages/shared/src";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestServer, type TestServer } from "./helpers/testServer";

let server: TestServer;

beforeAll(async () => {
  server = await startTestServer();
});

afterAll(async () => {
  await server.close();
  await server.prisma.$disconnect();
});

describe("HTTP basics", () => {
  it("answers an unknown /api path with 404 not_found", async () => {
    const res = await request(server.url).get("/api/nope");
    expect(res.status).toBe(404);
    expect(ApiErrorSchema.parse(res.body).error.code).toBe("not_found");
  });

  it("rejects a 17 kB JSON body with 413 payload_too_large", async () => {
    const res = await request(server.url)
      .post("/api/nope")
      .set("Origin", server.origin)
      .send({ text: "a".repeat(17 * 1024) });
    expect(res.status).toBe(413);
    expect(ApiErrorSchema.parse(res.body).error.code).toBe("payload_too_large");
  });

  it("rejects malformed JSON with 400 validation", async () => {
    const res = await request(server.url)
      .post("/api/nope")
      .set("Origin", server.origin)
      .set("Content-Type", "application/json")
      .send("{not json");
    expect(res.status).toBe(400);
    expect(ApiErrorSchema.parse(res.body).error.code).toBe("validation");
  });

  it("sets helmet headers on the health response", async () => {
    const res = await request(server.url).get("/api/health");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
  });
});
