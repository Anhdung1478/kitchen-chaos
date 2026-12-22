import { describe, expect, it } from "vitest";
import { MatchStartSchema, type MatchServerEvents } from "@kc/shared";
import { createStaticCatalog } from "../content/catalog";
import { FakeEngine } from "../match/fakeEngine";
import { MatchCoordinator, type MatchOutbound } from "../match/MatchCoordinator";
import type { SaveOutcome } from "../persistence/matchResultService";
import { RoomManager } from "../rooms/RoomManager";
import { ManualClock } from "../time/manualClock";
import { silentLogger } from "../util/logger";
import { scriptedRandom } from "../util/random";
import { ConnectionRegistry } from "./connections";
import { roomChannel } from "./handle";
import { onSocketConnected, onSocketDisconnected } from "./presence";
import type { KcSocket } from "./types";

const A = { userId: "11111111-1111-4111-8111-111111111111", displayName: "Al", chefId: "tomato" };
const B = { userId: "22222222-2222-4222-8222-222222222222", displayName: "Bo", chefId: "basil" };
const C = { userId: "33333333-3333-4333-8333-333333333333", displayName: "Cy", chefId: "mango" };

const msToTick = (n: number): number => Math.ceil((n * 1000) / 60) + 4;

interface FakeSocket {
  socket: KcSocket;
  emitted: [string, unknown][];
  joined: string[];
}

let nextSession = 0;
function fakeSocket(userId: string): FakeSocket {
  const emitted: [string, unknown][] = [];
  const joined: string[] = [];
  nextSession += 1;
  const socket = {
    id: `socket-${nextSession}`,
    data: { user: { userId }, sessionId: `session-${nextSession}` },
    emit: (event: string, payload: unknown) => {
      emitted.push([event, payload]);
      return true;
    },
    join: (channel: string) => {
      joined.push(channel);
    },
  } as unknown as KcSocket;
  return { socket, emitted, joined };
}

function setup() {
  const clock = new ManualClock();
  const engine = new FakeEngine({ record: true });
  const rooms = new RoomManager({
    clock,
    random: scriptedRandom({}),
    catalog: createStaticCatalog("test"),
    logger: silentLogger,
  });
  const toUser: {
    userId: string;
    event: keyof MatchServerEvents | "room:none";
    payload: unknown;
  }[] = [];
  const out: MatchOutbound = {
    toUser(userId, event, payload) {
      toUser.push({ userId, event, payload });
    },
    toRoom() {
      // not observed here
    },
  };
  const matches = new MatchCoordinator({
    engine,
    clock,
    random: scriptedRandom({}),
    rooms,
    out,
    logger: silentLogger,
  });
  rooms.addListener(matches);
  const connections = new ConnectionRegistry();
  const outcomes = new Map<string, SaveOutcome>();
  const saver = { outcomeFor: (matchId: string) => outcomes.get(matchId) };
  function startRoom(): string {
    const created = rooms.create(A);
    if (!created.ok) throw new Error(created.code);
    rooms.join(B, created.value.code);
    rooms.setReady(A.userId, true);
    rooms.setReady(B.userId, true);
    const started = rooms.start(A.userId);
    if (!started.ok) throw new Error(started.code);
    matches.launch(started.value.room);
    return created.value.code;
  }
  return { clock, engine, rooms, matches, connections, toUser, startRoom, saver, outcomes };
}

describe("onSocketConnected", () => {
  it("tells a user with no slot room:none {} and nothing else", () => {
    const { rooms, matches, saver } = setup();
    const c = fakeSocket(C.userId);
    onSocketConnected(c.socket, { rooms, matches, saver, replaced: false });
    expect(c.emitted).toEqual([["room:none", {}]]);
    expect(c.joined).toEqual([]);
  });

  it("attaches a lobby member to the room's channel and marks them connected", () => {
    const { rooms, matches, saver, toUser } = setup();
    const created = rooms.create(A);
    if (!created.ok) throw new Error(created.code);
    rooms.disconnect(A.userId);
    const a = fakeSocket(A.userId);
    onSocketConnected(a.socket, { rooms, matches, saver, replaced: false });
    expect(a.joined).toEqual([roomChannel(created.value.code)]);
    expect(rooms.findByUser(A.userId)?.player(A.userId)?.connected).toBe(true);
    expect(a.emitted).toEqual([]);
    expect(toUser).toEqual([]);
  });

  it("brings a disconnected player back into the match with match:start", () => {
    const { clock, engine, rooms, matches, saver, toUser, startRoom } = setup();
    const code = startRoom();
    clock.advance(msToTick(250));
    rooms.disconnect(B.userId);
    matches.playerDisconnected(B.userId);
    toUser.length = 0;
    const b = fakeSocket(B.userId);
    onSocketConnected(b.socket, { rooms, matches, saver, replaced: false });
    expect(b.joined).toEqual([roomChannel(code)]);
    expect(rooms.get(code)?.player(B.userId)?.connected).toBe(true);
    expect(engine.created[0]?.calls.connected).toEqual([
      [1, false],
      [1, true],
    ]);
    expect(toUser.map((s) => [s.userId, s.event])).toEqual([[B.userId, "match:start"]]);
    expect(MatchStartSchema.parse(toUser[0]?.payload).keyframe.tick).toBe(250);
  });

  it("sends match:start after a takeover and starts the slot's input again, with no playerBack", () => {
    const { clock, engine, rooms, matches, saver, toUser, startRoom } = setup();
    startRoom();
    clock.advance(msToTick(250));
    toUser.length = 0;
    onSocketConnected(fakeSocket(B.userId).socket, { rooms, matches, saver, replaced: true });
    expect(engine.created[0]?.calls.connected).toEqual([[1, true]]);
    expect(toUser.map((s) => [s.userId, s.event])).toEqual([[B.userId, "match:start"]]);
  });

  it("resends the result to a player who comes back in the results phase", () => {
    const { clock, rooms, matches, saver, toUser, startRoom } = setup();
    const code = startRoom();
    clock.advance(msToTick(781));
    expect(rooms.get(code)?.phase).toBe("results");
    rooms.disconnect(B.userId);
    toUser.length = 0;
    const b = fakeSocket(B.userId);
    onSocketConnected(b.socket, { rooms, matches, saver, replaced: false });
    expect(b.emitted).toEqual([["match:end", matches.lastResult(code)]]);
    expect(toUser).toEqual([]);
  });

  it("sends match:saved right after match:end once the result is saved", () => {
    const { clock, rooms, matches, saver, outcomes, startRoom } = setup();
    const code = startRoom();
    clock.advance(msToTick(781));
    const matchId = matches.lastResult(code)?.matchId ?? "";
    const openedStages = { [B.userId]: ["night-market"] };
    const personalBests = { [B.userId]: true };
    outcomes.set(matchId, { status: "already_saved", personalBests, openedStages });
    rooms.disconnect(B.userId);
    const b = fakeSocket(B.userId);
    onSocketConnected(b.socket, { rooms, matches, saver, replaced: false });
    expect(b.emitted).toEqual([
      ["match:end", matches.lastResult(code)],
      ["match:saved", { matchId, personalBests, openedStages: ["night-market"] }],
    ]);
  });
});

describe("onSocketDisconnected", () => {
  it("marks the player away and their slot disconnected during a match", () => {
    const { clock, engine, rooms, matches, connections, startRoom } = setup();
    const code = startRoom();
    clock.advance(msToTick(250));
    onSocketDisconnected(fakeSocket(B.userId).socket, { rooms, matches, connections });
    expect(rooms.get(code)?.player(B.userId)?.connected).toBe(false);
    expect(engine.created[0]?.calls.connected).toEqual([[1, false]]);
  });

  it("marks a lobby member away without any match call", () => {
    const { rooms, matches, connections } = setup();
    rooms.create(A);
    onSocketDisconnected(fakeSocket(A.userId).socket, { rooms, matches, connections });
    expect(rooms.findByUser(A.userId)?.player(A.userId)?.connected).toBe(false);
  });

  it("does nothing while the user has a live socket", () => {
    const { clock, engine, rooms, matches, connections, startRoom } = setup();
    const code = startRoom();
    clock.advance(msToTick(250));
    connections.register(fakeSocket(B.userId).socket);
    onSocketDisconnected(fakeSocket(B.userId).socket, { rooms, matches, connections });
    expect(rooms.get(code)?.player(B.userId)?.connected).toBe(true);
    expect(engine.created[0]?.calls.connected).toEqual([]);
  });
});
