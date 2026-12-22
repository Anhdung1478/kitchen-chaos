import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listStages } from "../../packages/game-content/src";
import {
  OkAckSchema,
  RoomAckSchema,
  RoomResyncAckSchema,
  roomServerPayloadSchemas,
  type RoomState,
} from "../../packages/shared/src";
import { LIMITS } from "../../apps/server/src/config/limits";
import { getTestPrisma, resetDatabase } from "./helpers/db";
import {
  closeSockets,
  connectSocket,
  connectAsUser,
  connectError,
  emitAck,
  nextEvent,
  pendingEvents,
  settle,
  waitForDisconnect,
  type ClientSocket,
} from "./helpers/sockets";
import { startTestServer, type TestServer } from "./helpers/testServer";

const prisma = getTestPrisma();

let server: TestServer;
const sockets: ClientSocket[] = [];

interface Player {
  socket: ClientSocket;
  userId: string;
  cookie: string;
}

beforeEach(async () => {
  await resetDatabase(prisma);
  // Every stage open: these tests choose kitchens directly (unlocking: stages.test.ts).
  server = await startTestServer({ config: { unlockAllStages: true } });
});

afterEach(async () => {
  closeSockets(sockets.splice(0));
  await server.close();
});

async function player(): Promise<Player> {
  const connected = await connectAsUser(server);
  sockets.push(connected.socket);
  expect(await nextEvent(connected.socket, "room:none")).toEqual({});
  return { socket: connected.socket, userId: connected.user.id, cookie: connected.cookie };
}

type Ack = { ok: boolean; code?: string; room?: RoomState; keyframe?: unknown };

const ACK_SCHEMAS = {
  "room:create": RoomAckSchema,
  "room:join": RoomAckSchema,
  "room:resync": RoomResyncAckSchema,
} as const;

/** Sends a request and returns its ack after checking it against the shared ack schema. */
async function ack(p: Player, event: string, payload: unknown = {}): Promise<Ack> {
  const raw = await emitAck<unknown>(p.socket, event, payload);
  const schema = ACK_SCHEMAS[event as keyof typeof ACK_SCHEMAS] ?? OkAckSchema;
  return schema.parse(raw) as Ack;
}

async function createRoom(host: Player): Promise<RoomState> {
  const result = await ack(host, "room:create");
  if (!result.ok || result.room === undefined) throw new Error("room:create failed");
  return result.room;
}

async function joinRoom(p: Player, code: string): Promise<RoomState> {
  const result = await ack(p, "room:join", { code: code.toLowerCase() });
  if (!result.ok || result.room === undefined) throw new Error(`room:join failed: ${result.code}`);
  return result.room;
}

async function state(p: Player): Promise<RoomState> {
  return roomServerPayloadSchemas["room:state"].parse(await nextEvent(p.socket, "room:state"));
}

/** A lobby of `n` players; every state event produced while it was built is drained. */
async function lobby(n: number): Promise<{ players: Player[]; code: string }> {
  const players: Player[] = [];
  for (let i = 0; i < n; i += 1) players.push(await player());
  const [host, ...rest] = players;
  if (host === undefined) throw new Error("no players");
  const room = await createRoom(host);
  for (const p of rest) await joinRoom(p, room.code);
  await settle(50);
  for (const p of players) while (pendingEvents(p.socket).includes("room:state")) await state(p);
  return { players, code: room.code };
}

describe("room events", () => {
  it("refuses a socket without a cookie and answers a user in no room", async () => {
    expect(await connectError(server, {})).toBe("unauthorized");
    const a = await player();
    expect(await ack(a, "room:setReady", { ready: true })).toEqual({
      ok: false,
      code: "not_in_room",
    });
    expect(await ack(a, "room:start")).toEqual({ ok: false, code: "not_in_room" });
    expect(await ack(a, "room:join", { code: "zzzzzz" })).toEqual({
      ok: false,
      code: "room_not_found",
    });
  });

  it("walks create, join, full, ready, start and match_in_progress", async () => {
    const [a, b, c, d, e] = [
      await player(),
      await player(),
      await player(),
      await player(),
      await player(),
    ] as [Player, Player, Player, Player, Player];
    const created = await createRoom(a);
    expect(created.phase).toBe("lobby");
    expect(created.levelId).toBe(listStages()[0]);
    expect(created.hostUserId).toBe(a.userId);
    expect(created.players.map((p) => [p.userId, p.slot])).toEqual([[a.userId, 0]]);

    const members: Player[] = [a];
    for (const [i, p] of [b, c, d].entries()) {
      const room = await joinRoom(p, created.code);
      expect(room.players.find((x) => x.userId === p.userId)?.slot).toBe(i + 1);
      // The joiner learns the state from its ack; everyone already inside gets `room:state`.
      for (const m of members) {
        const seen = await state(m);
        expect(seen.players.map((x) => x.userId)).toEqual([...members, p].map((x) => x.userId));
      }
      members.push(p);
    }
    expect(await ack(e, "room:join", { code: created.code })).toEqual({
      ok: false,
      code: "room_full",
    });

    for (const m of [a, b, c, d])
      while (pendingEvents(m.socket).includes("room:state")) await state(m);

    await ack(a, "room:setReady", { ready: true });
    await ack(b, "room:setReady", { ready: true });
    await ack(d, "room:setReady", { ready: true });
    expect(await ack(a, "room:start")).toEqual({ ok: false, code: "players_not_ready" });
    expect(await ack(b, "room:start")).toEqual({ ok: false, code: "not_host" });
    await ack(c, "room:setReady", { ready: true });
    expect(await ack(a, "room:start")).toEqual({ ok: true });
    for (const m of [a, b, c, d]) {
      let seen = await state(m);
      while (seen.phase !== "countdown") seen = await state(m);
      expect(seen.matchId).not.toBeNull();
    }
    expect(await ack(e, "room:join", { code: created.code })).toEqual({
      ok: false,
      code: "match_in_progress",
    });
  });

  it("applies level and chef changes and saves the chef", async () => {
    const { players } = await lobby(2);
    const [a, b] = players as [Player, Player];
    await ack(a, "room:setReady", { ready: true });
    await ack(b, "room:setReady", { ready: true });
    await settle(50);
    for (const m of players) while (pendingEvents(m.socket).includes("room:state")) await state(m);

    expect(await ack(b, "room:setLevel", { levelId: "night-market" })).toEqual({
      ok: false,
      code: "not_host",
    });
    expect(await ack(a, "room:setLevel", { levelId: "moon-base" })).toEqual({
      ok: false,
      code: "invalid_level",
    });
    expect(await ack(a, "room:setLevel", { levelId: "night-market" })).toEqual({ ok: true });
    for (const m of players) {
      const seen = await state(m);
      expect(seen.levelId).toBe("night-market");
      expect(seen.players.every((p) => !p.ready)).toBe(true);
    }

    expect(await ack(a, "room:setChef", { chefId: "banana" })).toEqual({
      ok: false,
      code: "invalid_chef",
    });
    expect(await ack(a, "room:setChef", { chefId: "mango" })).toEqual({ ok: true });
    const seen = await state(b);
    expect(seen.players.find((p) => p.userId === a.userId)?.chefId).toBe("mango");
    const profile = await prisma.playerProfile.findUnique({ where: { userId: a.userId } });
    expect(profile?.chefId).toBe("mango");
  });

  it("answers resync with the room, and not_in_room outside one", async () => {
    const a = await player();
    expect(await ack(a, "room:resync")).toEqual({ ok: false, code: "not_in_room" });
    const room = await createRoom(a);
    expect(await ack(a, "room:resync")).toEqual({ ok: true, room });
  });

  it("rejects bad payloads, and an emit without an ack leaves the socket usable", async () => {
    const a = await player();
    expect(await ack(a, "room:join", { code: 5 })).toEqual({ ok: false, code: "invalid_payload" });
    for (const code of ["ABC\u000023", "\u0000ABC23", "ABC23\u0085x"]) {
      expect(await ack(a, "room:join", { code })).toEqual({ ok: false, code: "invalid_payload" });
    }
    expect(await ack(a, "room:setReady", undefined)).toEqual({
      ok: false,
      code: "invalid_payload",
    });
    a.socket.emit("room:create", {});
    await settle(100);
    expect(a.socket.connected).toBe(true);
    expect(await ack(a, "room:resync")).toEqual({ ok: false, code: "not_in_room" });
  });

  it("rate-limits lobby requests: the 11th in one instant, then recovery", async () => {
    const a = await player();
    const replies = await Promise.all(Array.from({ length: 11 }, () => ack(a, "room:resync")));
    expect(replies.slice(0, 10).every((r) => r.code === "not_in_room")).toBe(true);
    expect(replies[10]).toEqual({ ok: false, code: "rate_limited" });
    server.clock.advance(1000);
    expect(await ack(a, "room:resync")).toEqual({ ok: false, code: "not_in_room" });
  });

  it("disconnects on the 21st invalid payload in 10 s, not the 20th", async () => {
    const a = await player();
    for (let burst = 0; burst < 2; burst += 1) {
      for (let i = 0; i < 10; i += 1) {
        expect(await ack(a, "room:join", { code: 5 })).toEqual({
          ok: false,
          code: "invalid_payload",
        });
      }
      server.clock.advance(1000);
    }
    expect(a.socket.connected).toBe(true);
    await ack(a, "room:join", { code: 5 }).catch(() => undefined);
    await waitForDisconnect(a.socket);
    expect(a.socket.connected).toBe(false);
  });

  it("passes the host on when the host leaves, and the code dies with the last player", async () => {
    const { players, code } = await lobby(2);
    const [a, b] = players as [Player, Player];
    expect(await ack(a, "room:leave")).toEqual({ ok: true });
    const seen = await state(b);
    expect(seen.hostUserId).toBe(b.userId);
    expect(seen.players).toHaveLength(1);
    expect(await ack(b, "room:leave")).toEqual({ ok: true });
    const c = await player();
    expect(await ack(c, "room:join", { code })).toEqual({ ok: false, code: "room_not_found" });
    // A leaver is out of the channel: later changes of the room do not reach them.
    expect(pendingEvents(a.socket)).not.toContain("room:state");
  });

  it("deletes an abandoned lobby after the empty-room time and closes an idle one", async () => {
    const { players, code } = await lobby(2);
    for (const p of players) p.socket.close();
    await settle(100);
    await server.clock.advanceAsync(LIMITS.emptyRoomMs + 1000);
    const c = await player();
    expect(await ack(c, "room:join", { code })).toEqual({ ok: false, code: "room_not_found" });

    const idle = await lobby(2);
    await server.clock.advanceAsync(LIMITS.idleLobbyMs + 1000);
    for (const p of idle.players) {
      const closed = roomServerPayloadSchemas["room:closed"].parse(
        await nextEvent(p.socket, "room:closed"),
      );
      expect(closed).toEqual({ reason: "idle" });
    }
    // The closed room's channel is empty: nobody is left in it to hear a later broadcast.
    expect(server.io.sockets.adapter.rooms.has(`room:${idle.code}`)).toBe(false);
  });

  it("leaves no pending timer after close, even with a held slot", async () => {
    const { players } = await lobby(2);
    const [, b] = players as [Player, Player];
    b.socket.close();
    await settle(100);
    expect(server.clock.pendingTimers()).toBeGreaterThan(0);
    await server.close();
    expect(server.clock.pendingTimers()).toBe(0);
    // afterEach closes it once more; give it a fresh server to close.
    server = await startTestServer();
  });

  it("gives a returning player their slot and the state, not room:none", async () => {
    const { players } = await lobby(2);
    const [a, b] = players as [Player, Player];
    b.socket.close();
    let seen = await state(a);
    expect(seen.players.find((p) => p.userId === b.userId)?.connected).toBe(false);
    const back = await connectSocket(server, { cookie: b.cookie });
    sockets.push(back);
    const mine = roomServerPayloadSchemas["room:state"].parse(await nextEvent(back, "room:state"));
    expect(mine.players.find((p) => p.userId === b.userId)?.connected).toBe(true);
    seen = await state(a);
    expect(seen.players.find((p) => p.userId === b.userId)?.connected).toBe(true);
    expect(pendingEvents(back)).not.toContain("room:none");
  });

  it("keeps the slot when a second connection replaces a live socket", async () => {
    const { players } = await lobby(2);
    const [a, b] = players as [Player, Player];
    const next = await connectSocket(server, { cookie: b.cookie });
    sockets.push(next);
    const mine = roomServerPayloadSchemas["room:state"].parse(await nextEvent(next, "room:state"));
    expect(mine.players).toHaveLength(2);
    expect(await nextEvent(b.socket, "session:replaced")).toEqual({});
    await waitForDisconnect(b.socket);
    await settle(100);
    expect(pendingEvents(next)).not.toContain("room:none");
    const player = server.services.rooms.findByUser(b.userId)?.player(b.userId);
    expect(player?.connected).toBe(true);
    // The replaced socket's disconnect was stale: A never saw B drop.
    while (pendingEvents(a.socket).includes("room:state")) {
      const seen = await state(a);
      expect(seen.players.find((p) => p.userId === b.userId)?.connected).toBe(true);
    }
  });

  it("keeps a chef chosen on this connection for the next room", async () => {
    const a = await player();
    await createRoom(a);
    expect(await ack(a, "room:setChef", { chefId: "mango" })).toEqual({ ok: true });
    expect(await ack(a, "room:leave")).toEqual({ ok: true });
    const room = await createRoom(a);
    expect(room.players[0]?.chefId).toBe("mango");
  });

  it("gives four default accounts four different looks without changing their profiles", async () => {
    const { players } = await lobby(4);
    const resynced = await ack(players[3] as Player, "room:resync");
    const seen = resynced.room as RoomState;
    expect(seen.players.map((p) => p.chefId)).toEqual(["tomato", "basil", "blueberry", "mango"]);
    for (const p of players) {
      const profile = await prisma.playerProfile.findUnique({ where: { userId: p.userId } });
      expect(profile?.chefId).toBe("tomato");
    }
  });

  it("restricts restart and backToLobby to the host and to the right phase", async () => {
    const { players, code } = await lobby(2);
    const [a, b] = players as [Player, Player];
    for (const event of ["room:restart", "room:backToLobby"]) {
      expect(await ack(a, event)).toEqual({ ok: false, code: "wrong_phase" });
      expect(await ack(b, event)).toMatchObject({ ok: false });
    }
    await ack(a, "room:setReady", { ready: true });
    await ack(b, "room:setReady", { ready: true });
    expect(await ack(a, "room:start")).toEqual({ ok: true });
    // No match runtime yet: play the countdown and the match out through the manager.
    server.services.rooms.markPlaying(code);
    server.services.rooms.markResults(code);
    for (const event of ["room:restart", "room:backToLobby"]) {
      expect(await ack(b, event)).toEqual({ ok: false, code: "not_host" });
    }
    expect(await ack(a, "room:backToLobby")).toEqual({ ok: true });
    expect(await ack(a, "room:restart")).toEqual({ ok: false, code: "wrong_phase" });
  });
});
