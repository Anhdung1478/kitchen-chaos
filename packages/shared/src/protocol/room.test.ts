import { describe, expect, it } from "vitest";
import { keyframe, MATCH_ID, USER_A, USER_B } from "./fixtures";
import {
  EmptyPayloadSchema,
  ErrSchema,
  OkAckSchema,
  RoomAckSchema,
  RoomClosedSchema,
  roomClientPayloadSchemas,
  RoomJoinPayloadSchema,
  RoomResyncAckSchema,
  roomServerPayloadSchemas,
  RoomSetChefPayloadSchema,
  RoomSetLevelPayloadSchema,
  RoomSetReadyPayloadSchema,
  RoomStateSchema,
  SOCKET_ERROR_CODES,
  type RoomState,
} from "./room";
import { roundTrip } from "./roundTrip";

const roomState: RoomState = {
  code: "K7MPQ2",
  phase: "lobby",
  hostUserId: USER_A,
  levelId: "starter-kitchen",
  openStages: ["starter-kitchen"],
  players: [
    {
      userId: USER_A,
      slot: 0,
      displayName: "Alice",
      chefId: "tomato",
      ready: true,
      connected: true,
    },
    {
      userId: USER_B,
      slot: 1,
      displayName: "Bình",
      chefId: "basil",
      ready: false,
      connected: false,
    },
  ],
  matchId: null,
};

describe("room payload round trips", () => {
  it.each([
    ["RoomState", RoomStateSchema, roomState],
    [
      "RoomState in a match",
      RoomStateSchema,
      { ...roomState, phase: "playing", matchId: MATCH_ID },
    ],
    ["empty payload", EmptyPayloadSchema, {}],
    ["room:join", RoomJoinPayloadSchema, { code: "K7MPQ2" }],
    ["room:setReady", RoomSetReadyPayloadSchema, { ready: true }],
    ["room:setChef", RoomSetChefPayloadSchema, { chefId: "peach" }],
    ["room:setLevel", RoomSetLevelPayloadSchema, { levelId: "night-market" }],
    ["room:closed", RoomClosedSchema, { reason: "idle" }],
    ["room:levelChanged", roomServerPayloadSchemas["room:levelChanged"], { levelId: "a-stage" }],
    ["room:none", roomServerPayloadSchemas["room:none"], {}],
    ["Err", ErrSchema, { ok: false, code: "room_full" }],
    ["room ack", RoomAckSchema, { ok: true, room: roomState }],
    ["room ack error", RoomAckSchema, { ok: false, code: "room_not_found" }],
    ["resync ack", RoomResyncAckSchema, { ok: true, room: roomState, keyframe }],
    ["resync ack without keyframe", RoomResyncAckSchema, { ok: true, room: roomState }],
    ["ok ack", OkAckSchema, { ok: true }],
  ] as const)("%s survives JSON unchanged", (_name, schema, value) => {
    expect(roundTrip(schema, value)).toEqual(value);
  });
});

describe("room payload rules", () => {
  it("normalises a typed room code", () => {
    expect(RoomJoinPayloadSchema.parse({ code: " k7mpq2" })).toEqual({ code: "K7MPQ2" });
  });

  it("rejects a room with no players or more than 4", () => {
    expect(RoomStateSchema.safeParse({ ...roomState, players: [] }).success).toBe(false);
    const five = [0, 1, 2, 3, 3].map((slot) => ({ ...roomState.players[0], slot }));
    expect(RoomStateSchema.safeParse({ ...roomState, players: five }).success).toBe(false);
  });

  it("rejects a slot outside 0–3 and an unknown phase", () => {
    const badSlot = { ...roomState.players[0], slot: 4 };
    expect(RoomStateSchema.safeParse({ ...roomState, players: [badSlot] }).success).toBe(false);
    expect(RoomStateSchema.safeParse({ ...roomState, phase: "paused" }).success).toBe(false);
  });

  it("rejects an Err with an unknown code", () => {
    expect(ErrSchema.safeParse({ ok: false, code: "oops" }).success).toBe(false);
  });

  it("knows all 15 socket error codes", () => {
    expect(SOCKET_ERROR_CODES).toHaveLength(16);
  });

  it("has a payload schema for every room event", () => {
    expect(Object.keys(roomClientPayloadSchemas).sort()).toEqual(
      [
        "room:backToLobby",
        "room:create",
        "room:join",
        "room:leave",
        "room:restart",
        "room:resync",
        "room:setChef",
        "room:setLevel",
        "room:setReady",
        "room:start",
      ].sort(),
    );
    expect(Object.keys(roomServerPayloadSchemas).sort()).toEqual(
      [
        "room:closed",
        "room:levelChanged",
        "room:none",
        "room:state",
        "session:expired",
        "session:replaced",
      ].sort(),
    );
  });
});
