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

describe("same-origin check on the running server", () => {
  it("refuses a POST without an Origin with 403 forbidden_origin", async () => {
    const res = await request(server.url).post("/api/nope").send({});
    expect(res.status).toBe(403);
    expect(ApiErrorSchema.parse(res.body).error.code).toBe("forbidden_origin");
  });

  it("refuses a POST with a foreign Origin with 403 forbidden_origin", async () => {
    const res = await request(server.url)
      .post("/api/nope")
      .set("Origin", "https://evil.example")
      .send({});
    expect(res.status).toBe(403);
    expect(ApiErrorSchema.parse(res.body).error.code).toBe("forbidden_origin");
  });

  it("refuses before the body is read, so a foreign oversized body is 403 and not 413", async () => {
    const res = await request(server.url)
      .post("/api/nope")
      .set("Origin", "https://evil.example")
      .send({ text: "a".repeat(17 * 1024) });
    expect(res.status).toBe(403);
  });

  it("lets a POST with the configured origin through to the 404 handler", async () => {
    const res = await request(server.url).post("/api/nope").set("Origin", server.origin).send({});
    expect(res.status).toBe(404);
    expect(ApiErrorSchema.parse(res.body).error.code).toBe("not_found");
  });

  it("lets a GET without an Origin through", async () => {
    const res = await request(server.url).get("/api/health");
    expect(res.status).toBe(200);
  });
});
