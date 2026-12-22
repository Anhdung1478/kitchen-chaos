import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { Agent, request } from "node:http";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startServer, type RunningServer } from "../bootstrap";
import { LIMITS } from "../config/limits";
import { createUnitTestDeps } from "../testing/deps";

const LIMIT = LIMITS.httpUnansweredRequests;

let server: RunningServer;
let webDir: string;
/** How many requests reached a route: `/api/profile` looks its cookie up. */
let lookups: number;

beforeEach(async () => {
  webDir = mkdtempSync(join(tmpdir(), "kc-unanswered-"));
  writeFileSync(join(webDir, "index.html"), "<!doctype html>");
  writeFileSync(join(webDir, "favicon.svg"), "<svg/>");
  const deps = createUnitTestDeps();
  deps.config = { ...deps.config, webDistDir: webDir };
  server = await startServer(deps, { port: 0 });
  lookups = 0;
  vi.spyOn(server.services.sessions, "resolve").mockImplementation(() => {
    lookups++;
    return Promise.resolve(null);
  });
});

afterEach(async () => {
  await server.close();
  vi.restoreAllMocks();
  rmSync(webDir, { recursive: true, force: true });
});

function get(path: string, extra = ""): string {
  return `GET ${path} HTTP/1.1\r\nHost: x\r\nCookie: kc_session=${"a".repeat(43)}\r\n${extra}\r\n`;
}

/** Node finishes the answer to a request with a body before it hands over the next request. */
const POST_LOGIN = [
  "POST /api/auth/login HTTP/1.1",
  "Host: x",
  "Origin: http://x",
  "Content-Type: application/json",
  "Content-Length: 2",
  "",
  "{}",
].join("\r\n");

/** Writes `text` at once on a new connection; resolves with the answers when the server closes it. */
function sendUntilClosed(text: string): Promise<number> {
  return new Promise((resolve) => {
    let received = "";
    const tcp = connect(server.port, "127.0.0.1", () => tcp.write(text));
    tcp.on("data", (data) => (received += data.toString("latin1")));
    tcp.on("error", () => undefined);
    tcp.once("close", () => resolve(received.split("HTTP/1.1 ").length - 1));
  });
}

async function expectHealthy(): Promise<void> {
  const answer = await fetch(`http://127.0.0.1:${server.port}/api/health`);
  expect(await answer.json()).toEqual({ ok: true });
}

describe("requests sent without waiting for the answers", () => {
  it.each([
    ["an API route", get("/api/profile")],
    ["a file of the web app", get("/favicon.svg")],
    ["a page of the web app", get("/profile")],
    ["a route with a body", POST_LOGIN],
    ["the Socket.IO path", get("/socket.io/")],
    ["an unknown Expect header", get("/api/health", "Expect: something\r\n")],
  ])("too many for %s: the connection is closed", async (_name, one) => {
    expect(await sendUntilClosed(one.repeat(2000))).toBeLessThanOrEqual(LIMIT);
    expect(lookups).toBeLessThanOrEqual(LIMIT);
    await expectHealthy();
  });

  it("as many as are allowed: all are answered", async () => {
    const last = get("/api/health", "Connection: close\r\n");
    expect(await sendUntilClosed(get("/api/profile").repeat(LIMIT - 1) + last)).toBe(LIMIT);
    expect(lookups).toBe(LIMIT - 1);
  });
});

it("answers 100 requests one after another on one connection", async () => {
  const agent = new Agent({ keepAlive: true, maxSockets: 1 });
  const ports = new Set<number | undefined>();
  try {
    for (let i = 0; i < 100; i++) {
      const path = ["/api/health", "/favicon.svg", "/profile"][i % 3];
      const status = await new Promise((resolve, reject) => {
        const req = request({ port: server.port, host: "127.0.0.1", path, agent }, (res) => {
          ports.add(res.socket.localPort);
          res.resume().once("end", () => resolve(res.statusCode));
        });
        req.once("error", reject).end();
      });
      expect(status).toBe(200);
    }
  } finally {
    agent.destroy();
  }
  expect(ports.size).toBe(1);
});
