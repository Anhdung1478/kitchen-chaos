import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  OkAckSchema,
  ProfileResponseSchema,
  RoomAckSchema,
  roomServerPayloadSchemas,
  type RoomPlayer,
  type RoomState,
} from "../../packages/shared/src";
import { getTestPrisma, resetDatabase } from "./helpers/db";
import {
  closeSockets,
  connectAsUser,
  emitAck,
  nextEvent,
  type ClientSocket,
} from "./helpers/sockets";
import { startTestServer, type TestServer } from "./helpers/testServer";

const prisma = getTestPrisma();

let server: TestServer;
const sockets: ClientSocket[] = [];

interface Player {
  socket: ClientSocket;
  userId: string;
  username: string;
  cookie: string;
}

beforeEach(async () => {
  await resetDatabase(prisma);
  server = await startTestServer();
});

afterEach(async () => {
  closeSockets(sockets.splice(0));
  await server.close();
});

async function player(): Promise<Player> {
  const connected = await connectAsUser(server);
  sockets.push(connected.socket);
  expect(await nextEvent(connected.socket, "room:none")).toEqual({});
  return {
    socket: connected.socket,
    userId: connected.user.id,
    username: connected.user.username,
    cookie: connected.cookie,
  };
}

function patchProfile(p: Player, body: Record<string, unknown>): request.Test {
  return request(server.url)
    .patch("/api/profile")
    .set("Cookie", p.cookie)
    .set("Origin", server.origin)
    .send(body);
}

async function roomAck(p: Player, event: "room:create" | "room:join", payload: object) {
  const ack = RoomAckSchema.parse(await emitAck<unknown>(p.socket, event, payload));
  if (!ack.ok) throw new Error(`${event} failed: ${ack.code}`);
  return ack.room;
}

function entry(room: RoomState, p: Player): RoomPlayer {
  const found = room.players.find((x) => x.userId === p.userId);
  if (found === undefined) throw new Error("player not in the room state");
  return found;
}

describe("a profile edit reaches the next room without a reconnect", () => {
  it("uses the new chef and display name for a room the player creates, and a joiner's join shows them", async () => {
    const host = await player();
    const guest = await player();

    const hostPatch = await patchProfile(host, { chefId: "mango", displayName: "Chef Mango" });
    expect(hostPatch.status).toBe(200);
    const guestPatch = await patchProfile(guest, { chefId: "taro", displayName: "Chef Taro" });
    expect(guestPatch.status).toBe(200);

    const created = await roomAck(host, "room:create", {});
    expect(entry(created, host)).toMatchObject({ chefId: "mango", displayName: "Chef Mango" });

    const joined = await roomAck(guest, "room:join", { code: created.code.toLowerCase() });
    expect(entry(joined, guest)).toMatchObject({ chefId: "taro", displayName: "Chef Taro" });
    expect(entry(joined, host)).toMatchObject({ chefId: "mango", displayName: "Chef Mango" });

    const broadcast = roomServerPayloadSchemas["room:state"].parse(
      await nextEvent(host.socket, "room:state"),
    );
    expect(entry(broadcast, guest)).toMatchObject({ chefId: "taro", displayName: "Chef Taro" });
  });

  it("a patch of only the display name keeps the chef, and of only the chef keeps the name", async () => {
    const a = await player();
    expect((await patchProfile(a, { displayName: "Only Name" })).status).toBe(200);
    const first = await roomAck(a, "room:create", {});
    expect(entry(first, a)).toMatchObject({ chefId: "tomato", displayName: "Only Name" });
    expect(OkAckSchema.parse(await emitAck<unknown>(a.socket, "room:leave", {}))).toEqual({
      ok: true,
    });

    expect((await patchProfile(a, { chefId: "peach" })).status).toBe(200);
    const second = await roomAck(a, "room:create", {});
    expect(entry(second, a)).toMatchObject({ chefId: "peach", displayName: "Only Name" });
  });

  it("leaves a player who is already in a room unchanged, and the next room uses the new values", async () => {
    const host = await player();
    const guest = await player();
    const created = await roomAck(host, "room:create", {});
    const before = entry(created, host);
    expect(before.displayName).toBe(host.username);

    expect((await patchProfile(host, { chefId: "mango", displayName: "Renamed" })).status).toBe(
      200,
    );

    const joined = await roomAck(guest, "room:join", { code: created.code });
    expect(entry(joined, host)).toMatchObject({
      chefId: before.chefId,
      displayName: host.username,
    });

    expect(OkAckSchema.parse(await emitAck<unknown>(host.socket, "room:leave", {}))).toEqual({
      ok: true,
    });
    const next = await roomAck(host, "room:create", {});
    expect(entry(next, host)).toMatchObject({ chefId: "mango", displayName: "Renamed" });
  });

  it("keeps the shape of the PATCH response and of GET /api/profile", async () => {
    const a = await player();
    const patch = await patchProfile(a, { chefId: "mango", displayName: "Chef Mango" });
    expect(patch.status).toBe(200);
    expect(Object.keys(patch.body)).toEqual(["profile"]);
    const get = await request(server.url).get("/api/profile").set("Cookie", a.cookie);
    expect(get.status).toBe(200);
    const parsed = ProfileResponseSchema.parse(get.body);
    expect(Object.keys(get.body).sort()).toEqual(["levelProgress", "openStages", "profile"]);
    expect(parsed.profile).toEqual(patch.body.profile);
    expect(parsed.profile).toMatchObject({ chefId: "mango", displayName: "Chef Mango" });
  });
});
