import { listStages } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { LIMITS } from "../config/limits";
import { createStaticCatalog } from "../content/catalog";
import { ManualClock } from "../time/manualClock";
import { silentLogger } from "../util/logger";
import { systemRandom } from "../util/random";
import { Room, type RoomMember, type RoomOutcome } from "./Room";
import { RoomManager } from "./RoomManager";
import type { StageProgress } from "./stages";

// Which stages a room may choose and start (milestone-11.md, "Winning and unlocking").

const [FIRST = "", SECOND = "", THIRD = ""] = listStages();

/** The player has won these stages with one star each. */
function won(...stages: string[]): StageProgress {
  return { bestStars: Object.fromEntries(stages.map((id) => [id, 1])), allOpen: false };
}

function member(userId: string, progress?: StageProgress): RoomMember {
  return { userId, displayName: userId, chefId: "tomato", ...(progress && { progress }) };
}

function codeOf(outcome: RoomOutcome<unknown>): string {
  return outcome.ok ? "ok" : outcome.code;
}

function manager(nodeEnv: "test" | "production" = "test") {
  const clock = new ManualClock();
  const rooms = new RoomManager({
    clock,
    random: systemRandom,
    catalog: createStaticCatalog(nodeEnv),
    logger: silentLogger,
  });
  const changedTo: string[] = [];
  rooms.addListener({
    roomChanged: () => undefined,
    levelChanged: (room) => changedTo.push(room.levelId),
    roomClosed: () => undefined,
    playerRemoved: () => undefined,
  });
  return { clock, rooms, changedTo };
}

/** A lobby of the two, the first as host. */
function lobby(host: StageProgress, guest: StageProgress) {
  const made = manager();
  const created = made.rooms.create(member("host", host));
  if (!created.ok) throw new Error(created.code);
  const room = created.value;
  made.rooms.join(member("guest", guest), room.code);
  return { ...made, room };
}

function play(rooms: RoomManager, room: Room): void {
  rooms.setReady("host", true);
  rooms.setReady("guest", true);
  expect(codeOf(rooms.start("host"))).toBe("ok");
  rooms.markPlaying(room.code);
}

describe("choosing a stage", () => {
  it("starts a player without progress on the first stage and opens nothing else", () => {
    const { rooms } = manager();
    const created = rooms.create(member("host"));
    expect(created.ok && created.value.toState()).toMatchObject({
      levelId: FIRST,
      openStages: [FIRST],
    });
    expect(codeOf(rooms.setLevel("host", SECOND))).toBe("level_locked");
    expect(codeOf(rooms.setLevel("host", "moon-base"))).toBe("invalid_level");
    expect(rooms.findByUser("host")?.levelId).toBe(FIRST);
  });

  it("opens the next stage after a win with exactly one star, and starts the room on it", () => {
    const { rooms, room } = lobby(won(FIRST), won());
    expect(room.toState()).toMatchObject({ levelId: SECOND, openStages: [FIRST, SECOND] });
    expect(codeOf(rooms.setLevel("host", FIRST))).toBe("ok");
    expect(codeOf(rooms.setLevel("host", THIRD))).toBe("level_locked");
  });

  it("does not count a match without a star", () => {
    const { rooms, room } = lobby({ bestStars: { [FIRST]: 0 }, allOpen: false }, won());
    expect(room.levelId).toBe(FIRST);
    expect(codeOf(rooms.setLevel("host", SECOND))).toBe("level_locked");
  });

  it("goes by the host's progress, whether the guest is ahead or behind", () => {
    const ahead = lobby(won(), won(FIRST, SECOND));
    expect(codeOf(ahead.rooms.setLevel("host", THIRD))).toBe("level_locked");
    expect(codeOf(ahead.rooms.setLevel("guest", THIRD))).toBe("not_host");

    const behind = lobby(won(FIRST, SECOND), won());
    expect(codeOf(behind.rooms.setLevel("host", THIRD))).toBe("ok");
    play(behind.rooms, behind.room);
  });

  it("opens the first stage of Busy Street when 3-7 is won, and not before", () => {
    const stages = listStages();
    const earlier = stages.slice(0, stages.indexOf("floating-restaurant"));

    const before = lobby(won(...earlier), won());
    expect(codeOf(before.rooms.setLevel("host", "street-corner"))).toBe("level_locked");

    const after = lobby(won(...earlier, "floating-restaurant"), won());
    expect(codeOf(after.rooms.setLevel("host", "street-corner"))).toBe("ok");
  });

  it("starts a player with every stage open on their first stage not won", () => {
    const { rooms } = manager();
    const created = rooms.create(member("host", { ...won(FIRST), allOpen: true }));
    expect(created.ok && created.value.toState()).toMatchObject({
      levelId: SECOND,
      openStages: listStages(),
    });
    expect(codeOf(rooms.setLevel("host", listStages().at(-1) ?? ""))).toBe("ok");
  });

  it("never locks the test kitchen, and does not know it where test levels are off", () => {
    const test = manager("test");
    test.rooms.create(member("host"));
    expect(codeOf(test.rooms.setLevel("host", "test-kitchen"))).toBe("ok");

    const production = manager("production");
    production.rooms.create(member("host"));
    expect(codeOf(production.rooms.setLevel("host", "test-kitchen"))).toBe("invalid_level");
  });
});

describe("starting", () => {
  it("checks the stage again at the start and at Play again", () => {
    // Built directly: the manager never leaves a locked stage in a lobby or on the results.
    const room = new Room({ code: "ABC234", host: member("host"), levelId: SECOND, now: 0 });
    expect(codeOf(room.checkStart("host"))).toBe("level_locked");
    expect(() => room.beginMatch("m", 0)).toThrow(/level_locked/);
  });
});

describe("a new host", () => {
  it("in the lobby changes a stage they have not opened, and clears ready flags", () => {
    const { rooms, room, changedTo } = lobby(won(FIRST, SECOND), won(FIRST));
    rooms.join(member("third", won()), room.code);
    rooms.setReady("third", true);
    rooms.leave("host");
    expect(room.levelId).toBe(SECOND);
    expect(room.player("third")?.ready).toBe(false);
    expect(changedTo).toEqual([SECOND]);
  });

  it("keeps a stage they have opened, without a message", () => {
    const { rooms, room, changedTo } = lobby(won(FIRST), won(FIRST, SECOND));
    rooms.leave("host");
    expect(room.levelId).toBe(SECOND);
    expect(changedTo).toEqual([]);
  });

  it("changes the stage on the results screen, also after the host migration", () => {
    const { rooms, room, clock, changedTo } = lobby(won(FIRST, SECOND), won());
    play(rooms, room);
    rooms.markResults(room.code);
    rooms.disconnect("host");
    clock.advance(LIMITS.hostMigrationMs);
    expect(room.hostUserId).toBe("guest");
    expect(room.levelId).toBe(FIRST);
    expect(changedTo).toEqual([FIRST]);
    rooms.connect("host");
    expect(codeOf(rooms.restart("guest"))).toBe("ok");
  });

  it("who took over during a match keeps the stage until the match ends", () => {
    const { rooms, room, changedTo } = lobby(won(FIRST, SECOND), won());
    play(rooms, room);
    rooms.leave("host");
    expect(room.levelId).toBe(THIRD);
    expect(changedTo).toEqual([]);
    rooms.markResults(room.code);
    expect(room.levelId).toBe(FIRST);
    expect(changedTo).toEqual([FIRST]);
  });
});

describe("a saved match", () => {
  it("opens the next stage for the host, for Play again and the lobby", () => {
    const { rooms, room } = lobby(won(), won());
    play(rooms, room);
    rooms.markResults(room.code);
    rooms.recordStars("guest", FIRST, 1);
    expect(room.toState().openStages).toEqual([FIRST]);
    rooms.recordStars("host", FIRST, 1);
    expect(room.toState()).toMatchObject({ levelId: FIRST, openStages: [FIRST, SECOND] });
    expect(codeOf(rooms.backToLobby("host"))).toBe("ok");
    expect(codeOf(rooms.setLevel("host", SECOND))).toBe("ok");
    // The guest's own stars count once they host.
    rooms.leave("host");
    expect(room.toState()).toMatchObject({ levelId: SECOND, openStages: [FIRST, SECOND] });
  });

  it("never lowers stars and ignores a player without a room", () => {
    const { rooms, room } = lobby(won(FIRST), won());
    rooms.recordStars("host", FIRST, 0);
    rooms.recordStars("stranger", FIRST, 3);
    expect(room.player("host")?.progress.bestStars[FIRST]).toBe(1);
  });
});
