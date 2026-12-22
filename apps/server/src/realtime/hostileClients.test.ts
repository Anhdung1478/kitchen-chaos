import { io as connectClient, type Socket } from "socket.io-client";
import * as msgpackParser from "socket.io-msgpack-parser";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startServer, type RunningServer } from "../bootstrap";
import { LIMITS } from "../config/limits";
import { createUnitTestDeps } from "../testing/deps";
import { ManualClock } from "../time/manualClock";

// What one connection sends must not reach the server's health or another player.

let server: RunningServer;
let clock: ManualClock;
let origin: string;
const clients: { close(): void }[] = [];
const crashes: unknown[] = [];
const onCrash = (error: unknown) => crashes.push(error);

beforeEach(async () => {
  clock = new ManualClock();
  server = await startServer({ ...createUnitTestDeps(), clock }, { port: 0 });
  origin = `http://127.0.0.1:${server.port}`;
  // No database in unit tests: the cookie "a…a" is the user "a".
  vi.spyOn(server.services.sessions, "resolve").mockImplementation((token) => {
    const name = String(token).charAt(0);
    return Promise.resolve({
      user: {
        sessionId: `s-${name}`,
        userId: `u-${name}`,
        username: name,
        displayName: name,
        chefId: "basil",
      },
      expiresAt: new Date(0),
      refreshed: false,
    });
  });
  process.on("uncaughtException", onCrash);
  process.on("unhandledRejection", onCrash);
});

afterEach(async () => {
  process.off("uncaughtException", onCrash);
  process.off("unhandledRejection", onCrash);
  for (const client of clients.splice(0)) client.close();
  await server.close();
  vi.restoreAllMocks();
  expect(crashes.splice(0)).toEqual([]);
});

/** A logged-in game client. */
function player(name: string): Promise<Socket> {
  const socket = connectClient(origin, {
    transports: ["websocket"],
    parser: msgpackParser,
    reconnection: false,
    forceNew: true,
    extraHeaders: { Origin: origin, Cookie: `kc_session=${name.repeat(43)}` },
  });
  clients.push(socket);
  return new Promise((resolve, reject) => {
    socket.once("connect", () => resolve(socket));
    socket.once("connect_error", reject);
  });
}

function disconnected(socket: Socket): Promise<string> {
  return new Promise((resolve) => socket.once("disconnect", resolve));
}

/** Sends one message as it is, past the client's parser. */
function sendRaw(socket: Socket, message: Buffer): void {
  socket.io.engine.write(message);
}

/** A plain WebSocket that never logs in; `closed` resolves when the server has ended it. */
async function stranger(): Promise<{ ws: WebSocket; closed: Promise<void> }> {
  const url = `ws://127.0.0.1:${server.port}/socket.io/?EIO=4&transport=websocket`;
  const ws = new WebSocket(url, { headers: { Origin: origin } } as unknown as string[]);
  clients.push(ws);
  const closed = new Promise<void>((resolve) => ws.addEventListener("close", () => resolve()));
  await new Promise((resolve) => {
    ws.addEventListener("open", resolve);
    ws.addEventListener("error", resolve);
  });
  return { ws, closed };
}

async function expectPlaying(socket: Socket): Promise<void> {
  expect(socket.connected).toBe(true);
  expect(await socket.timeout(2000).emitWithAck("room:resync", {})).toEqual({
    ok: false,
    code: "not_in_room",
  });
}

const array32 = [0xdd, 0x01, 0xff, 0xff, 0xff];
const BAD_MESSAGES: readonly (readonly [string, Buffer])[] = [
  [
    "lists longer than the message",
    Buffer.from(Array.from({ length: 3200 }, () => array32).flat()),
  ],
  ["an extension longer than the message", Buffer.from([0xc9, 0x12, 0, 0, 0, 0])],
  ["deep nesting", Buffer.alloc(LIMITS.socketMaxPayloadBytes, 0x91)],
  ["nothing", Buffer.alloc(0)],
  ["a value that is no packet", Buffer.from([0xc0])],
];

describe("a message that is no packet", () => {
  it.each(BAD_MESSAGES)("%s: ends a connection that has not logged in", async (_name, message) => {
    const other = await player("b");
    const { ws, closed } = await stranger();
    ws.send(message);
    await closed;
    await expectPlaying(other);
  });

  it.each(BAD_MESSAGES)("%s: ends the player's own connection only", async (_name, message) => {
    const [bad, other] = [await player("a"), await player("b")];
    const reason = disconnected(bad);
    sendRaw(bad, message);
    expect(await reason).toBe("transport close");
    await expectPlaying(other);
  });

  it("as text: ends the connection", async () => {
    const { ws, closed } = await stranger();
    ws.send("4text");
    await closed;
  });
});
