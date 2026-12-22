import { beforeEach, describe, expect, it } from "vitest";
import type { RoomState } from "../net/protocol";
import { selectConnectionMessage, selectIsHost, selectMyPlayer, useRoom } from "./room";

const HOST = "11111111-1111-4111-8111-111111111111";
const GUEST = "22222222-2222-4222-8222-222222222222";

const ROOM: RoomState = {
  code: "ABC234",
  phase: "lobby",
  hostUserId: HOST,
  levelId: "starter-kitchen",
  openStages: [],
  players: [
    { userId: HOST, slot: 0, displayName: "Host", chefId: "tomato", ready: false, connected: true },
    { userId: GUEST, slot: 1, displayName: "Guest", chefId: "onion", ready: true, connected: true },
  ],
  matchId: null,
};

beforeEach(() =>
  useRoom.setState({ room: null, status: "idle", closedNotice: null, roomKnown: true }),
);

describe("room store", () => {
  it("starts with no room, idle, no notice and the room known", () => {
    expect(useRoom.getState()).toMatchObject({
      room: null,
      status: "idle",
      closedNotice: null,
      roomKnown: true,
    });
  });

  it("sets whether the room is known", () => {
    useRoom.getState().setRoomKnown(false);
    expect(useRoom.getState().roomKnown).toBe(false);
  });

  it.each([
    ["idle", null],
    ["connecting", null],
    ["connected", null],
    ["reconnecting", "error.offline"],
    ["offline", "error.connectionLost"],
  ] as const)("selectConnectionMessage while %s is %s", (status, expected) => {
    useRoom.getState().setStatus(status);
    expect(selectConnectionMessage(useRoom.getState())).toBe(expected);
  });

  it("sets the room, the status and the closed notice", () => {
    useRoom.getState().setRoom(ROOM);
    useRoom.getState().setStatus("reconnecting");
    useRoom.getState().setClosedNotice("idle");
    expect(useRoom.getState()).toMatchObject({
      room: ROOM,
      status: "reconnecting",
      closedNotice: "idle",
    });
    useRoom.getState().setRoom(null);
    useRoom.getState().setClosedNotice(null);
    expect(useRoom.getState()).toMatchObject({ room: null, closedNotice: null });
  });

  it("selectMyPlayer finds the player by user id", () => {
    useRoom.getState().setRoom(ROOM);
    expect(selectMyPlayer(useRoom.getState(), GUEST)?.slot).toBe(1);
    expect(selectMyPlayer(useRoom.getState(), "someone-else")).toBeNull();
    expect(selectMyPlayer(useRoom.getState(), undefined)).toBeNull();
  });

  it("selectMyPlayer is null without a room", () => {
    expect(selectMyPlayer(useRoom.getState(), HOST)).toBeNull();
  });

  it("selectIsHost is true only for the host", () => {
    expect(selectIsHost(useRoom.getState(), HOST)).toBe(false);
    useRoom.getState().setRoom(ROOM);
    expect(selectIsHost(useRoom.getState(), HOST)).toBe(true);
    expect(selectIsHost(useRoom.getState(), GUEST)).toBe(false);
    expect(selectIsHost(useRoom.getState(), undefined)).toBe(false);
  });
});
