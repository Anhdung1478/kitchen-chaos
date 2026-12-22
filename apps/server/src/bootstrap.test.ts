import { io as connectClient, type Socket } from "socket.io-client";
import * as msgpackParser from "socket.io-msgpack-parser";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  SOCKET_PING_INTERVAL_MS,
  SOCKET_PING_TIMEOUT_MS,
  startServer,
  type RunningServer,
} from "./bootstrap";
import { createUnitTestDeps } from "./testing/deps";

let server: RunningServer;
let baseUrl: string;

beforeAll(async () => {
  server = await startServer(createUnitTestDeps(), { port: 0 });
  baseUrl = `http://127.0.0.1:${server.port}`;
});

afterAll(async () => {
  await server.close();
});

/** Resolves "connected" or the connect_error message, then closes the client. */
function tryConnect(socket: Socket): Promise<string> {
  return new Promise((resolve) => {
    socket.on("connect", () => {
      socket.close();
      resolve("connected");
    });
    socket.on("connect_error", (error) => {
      socket.close();
      resolve(`error: ${error.message}`);
    });
  });
}

describe("startServer", () => {
  it("probes a socket every 5 s and gives it 5 s to answer", () => {
    expect(SOCKET_PING_INTERVAL_MS).toBe(5000);
    expect(SOCKET_PING_TIMEOUT_MS).toBe(5000);
    expect(server.io.engine.opts.pingInterval).toBe(5000);
    expect(server.io.engine.opts.pingTimeout).toBe(5000);
  });

  it("rejects when the port is already in use", async () => {
    await expect(startServer(createUnitTestDeps(), { port: server.port })).rejects.toThrow(
      /EADDRINUSE/,
    );
  });

  it("serves GET /api/health over HTTP", async () => {
    const response = await fetch(`${baseUrl}/api/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });

  it("accepts an authenticated Socket.IO client using the msgpack parser over WebSocket", async () => {
    // No database in unit tests: the session look-up is stubbed.
    const resolve = vi.spyOn(server.services.sessions, "resolve").mockResolvedValue({
      user: {
        sessionId: "session-1",
        userId: "user-1",
        username: "alice",
        displayName: "Alice",
        chefId: "onion",
      },
      expiresAt: new Date(0),
      refreshed: false,
    });
    try {
      const socket = connectClient(baseUrl, {
        transports: ["websocket"],
        parser: msgpackParser,
        reconnection: false,
        extraHeaders: { Origin: baseUrl, Cookie: `kc_session=${"a".repeat(43)}` },
      });
      expect(await tryConnect(socket)).toBe("connected");
    } finally {
      resolve.mockRestore();
    }
  });

  it("refuses a Socket.IO client without a session", async () => {
    const socket = connectClient(baseUrl, {
      transports: ["websocket"],
      parser: msgpackParser,
      reconnection: false,
      extraHeaders: { Origin: baseUrl },
    });
    expect(await tryConnect(socket)).toBe("error: unauthorized");
  });

  it("refuses the HTTP long-polling transport", async () => {
    const socket = connectClient(baseUrl, {
      transports: ["polling"],
      parser: msgpackParser,
      reconnection: false,
    });
    expect(await tryConnect(socket)).toMatch(/^error:/);
  });
});

describe("UNLOCK_ALL_STAGES", () => {
  it.each([
    ["production", true, 1],
    ["production", false, 0],
    ["development", true, 0],
  ] as const)("in %s with the setting %s warns %i time(s)", async (nodeEnv, on, times) => {
    const warn = vi.fn();
    const deps = createUnitTestDeps();
    const running = await startServer(
      {
        ...deps,
        config: { ...deps.config, nodeEnv, unlockAllStages: on },
        logger: { ...deps.logger, warn },
      },
      { port: 0 },
    );
    await running.close();
    expect(warn.mock.calls.filter(([m]) => String(m).includes("UNLOCK_ALL_STAGES"))).toHaveLength(
      times,
    );
  });
});
