import { describe, expect, it } from "vitest";
import type { RoomPlayer, RoomState } from "../../net/protocol";
import { effectivePlayerCount, pickableLevels, startState } from "./lobbyRules";

function player(slot: 0 | 1 | 2 | 3, over: Partial<RoomPlayer> = {}): RoomPlayer {
  return {
    userId: `u${slot}`,
    slot,
    displayName: `P${slot}`,
    chefId: "tomato",
    ready: false,
    connected: true,
    ...over,
  };
}

function room(players: RoomPlayer[]): RoomState {
  return {
    code: "ABC234",
    phase: "lobby",
    hostUserId: "u0",
    levelId: "starter-kitchen",
    players,
    matchId: null,
  };
}

describe("startState", () => {
  it("lets a host who is alone start, ready or not, with no hint", () => {
    for (const ready of [false, true]) {
      expect(startState(room([player(0, { ready })]), "u0")).toEqual({
        canStart: true,
        hint: null,
      });
    }
  });
  it("needs ready again as soon as a second player is connected", () => {
    const r = room([player(0), player(1, { ready: true })]);
    expect(startState(r, "u0")).toEqual({ canStart: false, hint: "needReady" });
  });
  it("needs players when nobody is connected", () => {
    const r = room([player(0, { ready: true, connected: false })]);
    expect(startState(r, "u0")).toEqual({ canStart: false, hint: "needPlayers" });
  });
  it("keeps the ready rule when the only connected player is not the host", () => {
    const r = room([player(0, { connected: false }), player(1)]);
    expect(startState(r, "u0").hint).toBe("needReady");
    expect(startState(r, "u1").hint).toBe("notHost");
  });
  it("needs ready when a connected player is not ready", () => {
    expect(startState(room([player(0, { ready: true }), player(1)]), "u0")).toEqual({
      canStart: false,
      hint: "needReady",
    });
  });
  it("needs ready when only the host is not ready", () => {
    expect(startState(room([player(0), player(1, { ready: true })]), "u0").hint).toBe("needReady");
  });
  it("can start when everyone is ready", () => {
    expect(
      startState(room([player(0, { ready: true }), player(1, { ready: true })]), "u0"),
    ).toEqual({ canStart: true, hint: null });
  });
  it("ignores a disconnected unready player", () => {
    const r = room([
      player(0, { ready: true }),
      player(1, { ready: true }),
      player(2, { connected: false }),
    ]);
    expect(startState(r, "u0").canStart).toBe(true);
  });
  it("does not count a disconnected player: the host left with one is alone", () => {
    const r = room([player(0), player(1, { connected: false })]);
    expect(startState(r, "u0")).toEqual({ canStart: true, hint: null });
  });
  it("is notHost for everyone but the host, even when ready", () => {
    const r = room([player(0, { ready: true }), player(1, { ready: true })]);
    expect(startState(r, "u1")).toEqual({ canStart: false, hint: "notHost" });
    expect(startState(r, "nobody").hint).toBe("notHost");
  });
});

describe("effectivePlayerCount", () => {
  it("is 1 with one connected player, and with none", () => {
    expect(effectivePlayerCount(room([player(0), player(1, { connected: false })]))).toBe(1);
    expect(effectivePlayerCount(room([player(0, { connected: false })]))).toBe(1);
  });
  it("is 2 with two connected players", () => {
    expect(effectivePlayerCount(room([player(0), player(1)]))).toBe(2);
  });
  it("is 3 with three connected players", () => {
    expect(effectivePlayerCount(room([player(0), player(1), player(2)]))).toBe(3);
  });
  it("is 4 with four", () => {
    expect(effectivePlayerCount(room([player(0), player(1), player(2), player(3)]))).toBe(4);
  });
});

describe("pickableLevels", () => {
  it("leaves out the test kitchen in production", () => {
    const ids = pickableLevels("production");
    expect(ids).not.toContain("test-kitchen");
    expect(ids).toContain("starter-kitchen");
  });
  it("ends with the test kitchen in test mode", () => {
    expect(pickableLevels("test").at(-1)).toBe("test-kitchen");
  });
});
