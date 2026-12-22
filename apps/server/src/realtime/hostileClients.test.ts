import { connect as connectTcp, type Socket as NetSocket } from "node:net";
import { io as connectClient, type Socket } from "socket.io-client";
import * as msgpackParser from "socket.io-msgpack-parser";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startServer, type RunningServer } from "../bootstrap";
import { LIMITS } from "../config/limits";
import { createUnitTestDeps } from "../testing/deps";
import { ManualClock } from "../time/manualClock";
import { MessageBudget } from "./floodGuard";

// What one connection sends must not reach the server's health or another player.

const { burst, perSecond, extraCostBytes } = LIMITS.socketFlood;
/** A connection silent for longer is given up (ping interval + timeout), so no more can pile up. */
const LONGEST_LAG_S = 10;
/** The most a game client sends: one input per tick, and the lobby requests that are let through. */
const REAL_PER_SECOND = 60 + LIMITS.socketLobbyRequests.limit;

describe("MessageBudget", () => {
  it("lets a real client play for an hour", () => {
    const clock = new ManualClock();
    const budget = new MessageBudget(clock);
    for (let second = 0; second < 3600; second++) {
      for (let i = 0; i < REAL_PER_SECOND; i++) expect(budget.spend(100)).toBe(true);
      clock.advance(1000);
    }
  });

  it("has room for four times what a real client can send after the longest lag", () => {
    const backlog = LONGEST_LAG_S * REAL_PER_SECOND;
    expect(burst).toBeGreaterThanOrEqual(4 * backlog);
    const budget = new MessageBudget(new ManualClock());
    for (let i = 0; i < 4 * backlog; i++) expect(budget.spend(100)).toBe(true);
  });

  it("ends after the burst and refills with time, never above the burst", () => {
    const clock = new ManualClock();
    const budget = new MessageBudget(clock);
    clock.advance(3_600_000);
    for (let i = 0; i < burst; i++) expect(budget.spend(0)).toBe(true);
    clock.advance(1000);
    for (let i = 0; i < perSecond; i++) expect(budget.spend(0)).toBe(true);
    expect(budget.spend(0)).toBe(false);
  });

  it("counts a large message as several", () => {
    const budget = new MessageBudget(new ManualClock());
    const cost = 1 + LIMITS.socketMaxPayloadBytes / extraCostBytes;
    const fit = Math.floor(burst / cost);
    for (let i = 0; i < fit; i++) expect(budget.spend(LIMITS.socketMaxPayloadBytes)).toBe(true);
    expect(budget.spend(LIMITS.socketMaxPayloadBytes)).toBe(false);
  });
});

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
async function stranger(
  query = "",
): Promise<{ ws: WebSocket; closed: Promise<void>; first: Promise<string> }> {
  const url = `ws://127.0.0.1:${server.port}/socket.io/?EIO=4&transport=websocket${query}`;
  const ws = new WebSocket(url, { headers: { Origin: origin } } as unknown as string[]);
  clients.push(ws);
  const closed = new Promise<void>((resolve) => ws.addEventListener("close", () => resolve()));
  const first = new Promise<string>((resolve) => {
    ws.addEventListener("message", ({ data }) => resolve(String(data)));
  });
  await new Promise((resolve) => {
    ws.addEventListener("open", resolve);
    ws.addEventListener("error", resolve);
  });
  return { ws, closed, first };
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

describe("a connection that sends too much", () => {
  it("is disconnected by the server, once, while another player goes on", async () => {
    const [bad, other] = [await player("a"), await player("b")];
    const ended = vi.spyOn(server.services.rooms, "disconnect");
    const reason = disconnected(bad);
    for (let seq = 0; seq <= burst + 500; seq++) {
      bad.emit("match:input", { seq, mx: 1, my: 0, prep: false });
    }
    // The web client tries once more after this reason, then stops.
    expect(await reason).toBe("io server disconnect");
    expect(server.realtime.connections.size()).toBe(1);
    await expectPlaying(other);
    expect(ended.mock.calls.filter(([userId]) => userId === "u-a").length).toBeLessThanOrEqual(1);
    clock.advance(LIMITS.socketFloodCloseMs);
    await vi.waitFor(() => expect(server.io.engine.clientsCount).toBe(1));
  });

  it("is closed before a login too, also for frames that carry no packet", async () => {
    const { ws, closed } = await stranger();
    const before = clock.pendingTimers();
    for (let i = 0; i <= burst; i++) ws.send("3");
    await vi.waitFor(() => expect(clock.pendingTimers()).toBe(before + 1));
    clock.advance(LIMITS.socketFloodCloseMs);
    await closed;
    expect(clock.pendingTimers()).toBe(before);
  });

  it("does not hit a player whose inputs of a whole lag arrive at once", async () => {
    const socket = await player("a");
    for (let seq = 0; seq < LONGEST_LAG_S * REAL_PER_SECOND; seq++) {
      socket.emit("match:input", { seq, mx: 1, my: 0, prep: false });
    }
    await expectPlaying(socket);
  });

  it("leaves no timer behind when the server stops first", async () => {
    const before = clock.pendingTimers();
    const { ws } = await stranger();
    for (let i = 0; i <= burst; i++) ws.send("3");
    await vi.waitFor(() => expect(clock.pendingTimers()).toBe(before + 1));
    await server.close();
    expect(clock.pendingTimers()).toBe(0);
  });

  it("cannot move to a second WebSocket", async () => {
    const { ws, first } = await stranger();
    const { sid } = JSON.parse((await first).slice(1)) as { sid: string };
    const second = await stranger(`&sid=${sid}`);
    await second.closed;
    expect(ws.readyState).toBe(WebSocket.OPEN);
  });
});

/** One masked WebSocket frame (all-zero mask) of fewer than 126 bytes. */
function frame(opcode: number, fin: boolean, data: Buffer): Buffer {
  const head = Buffer.from([(fin ? 0x80 : 0) | opcode, 0x80 | data.length, 0, 0, 0, 0]);
  return Buffer.concat([head, data]);
}

/** A message in `count` fragments: all its bytes in the first, the others empty. */
function inFragments(message: Buffer, count: number): Buffer {
  const rest = Array.from({ length: count - 1 }, (_, i) =>
    frame(0, i === count - 2, Buffer.alloc(0)),
  );
  return Buffer.concat([frame(2, count === 1, message), ...rest]);
}

/** A WebSocket written by hand with a session cookie; `received` is all the server has sent. */
async function handmade(): Promise<{
  tcp: NetSocket;
  received: () => string;
  closed: Promise<void>;
}> {
  const tcp = connectTcp(server.port, "127.0.0.1");
  clients.push({ close: () => tcp.destroy() });
  let received = "";
  tcp.on("data", (data) => (received += data.toString("latin1")));
  tcp.on("error", () => undefined);
  const closed = new Promise<void>((resolve) => tcp.once("close", () => resolve()));
  tcp.write(
    [
      "GET /socket.io/?EIO=4&transport=websocket HTTP/1.1",
      `Host: 127.0.0.1:${server.port}`,
      `Origin: ${origin}`,
      `Cookie: kc_session=${"a".repeat(43)}`,
      "Upgrade: websocket",
      "Connection: Upgrade",
      "Sec-WebSocket-Version: 13",
      `Sec-WebSocket-Key: ${Buffer.alloc(16).toString("base64")}`,
      "\r\n",
    ].join("\r\n"),
  );
  await vi.waitFor(() => expect(received).toContain('"pingInterval"'));
  return { tcp, received: () => received, closed };
}

describe("a message in fragments", () => {
  const encoded = new msgpackParser.Encoder().encode({ type: 0, nsp: "/", data: undefined });
  const login = Buffer.from((encoded as unknown as Uint8Array[])[0]!);

  it("is read when it has as many as are allowed", async () => {
    const { tcp } = await handmade();
    tcp.write(inFragments(login, LIMITS.socketMaxFragments));
    await vi.waitFor(() => expect(server.realtime.connections.size()).toBe(1));
  });

  it("closes its connection when it has more, while another player goes on", async () => {
    const other = await player("b");
    const { tcp, closed } = await handmade();
    tcp.write(inFragments(login, LIMITS.socketMaxFragments + 1));
    await closed;
    expect(server.realtime.connections.size()).toBe(1);
    await expectPlaying(other);
  });
});
