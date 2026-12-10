import { io as connectClient, type Socket } from "socket.io-client";
import * as msgpackParser from "socket.io-msgpack-parser";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startServer, type RunningServer } from "./server";

let server: RunningServer;
let baseUrl: string;

beforeAll(async () => {
  server = await startServer(0, "127.0.0.1");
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
  it("serves GET /api/health over HTTP", async () => {
    const response = await fetch(`${baseUrl}/api/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });

  it("accepts a Socket.IO client using the msgpack parser over WebSocket", async () => {
    const socket = connectClient(baseUrl, {
      transports: ["websocket"],
      parser: msgpackParser,
      reconnection: false,
    });
    expect(await tryConnect(socket)).toBe("connected");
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
