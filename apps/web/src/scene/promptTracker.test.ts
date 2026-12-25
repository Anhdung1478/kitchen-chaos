import { afterEach, describe, expect, it, vi } from "vitest";
import { getLevel } from "@kc/game-content";
import * as core from "@kc/game-core";
import type { MatchRuntime } from "../game/runtime";
import { PLAYER_FLAG, type ItemSnap } from "../net/protocol";
import { makeDelta, makeItemSnap, makePlayerSnap } from "../game/testing/snapshots";
import { PromptTracker } from "./promptTracker";
import {
  FACING_UP as UP,
  runtimeAt,
  stationIdAt,
  type RuntimeAtOptions,
} from "./testing/runtimeAt";

vi.mock("@kc/game-core", async (importOriginal) => {
  const real = await importOriginal<typeof import("@kc/game-core")>();
  return { ...real, promptFor: vi.fn(real.promptFor) };
});

let disposers: (() => void)[] = [];
afterEach(() => {
  for (const d of disposers) d();
  disposers = [];
  vi.mocked(core.promptFor).mockClear();
});

function runtimeWith(opts: RuntimeAtOptions): MatchRuntime {
  const made = runtimeAt(opts);
  disposers.push(made.dispose);
  return made.runtime;
}

/** The starter kitchen's plate stack and the side (above or below) a chef can stand on. */
function getStack(): { x: number; y: number; dy: number } {
  const level = core.loadLevel(getLevel("starter-kitchen"), 2);
  const s = level.stations.find((st) => st.type === "plate-stack");
  if (s === undefined) throw new Error("no plate stack");
  return { x: s.x, y: s.y, dy: core.isWalkableTile(level, s.x, s.y + 1) ? 1 : -1 };
}

describe("PromptTracker (real core, real content)", () => {
  it("gives takeFromCrate with the crate's ingredient when my chef stands at a crate facing it", () => {
    const runtime = runtimeWith({ x: 3.5, y: 2.5, facing: UP });
    const crateId = stationIdAt(runtime, 3, 1);
    expect(runtime.level.stations[crateId - 1]?.crateIngredient).toBe("pork");
    const prompt = new PromptTracker(runtime).update();
    expect(prompt?.interact.kind).toBe("takeFromCrate");
    expect(prompt?.subject).toBe("pork");
    expect(prompt?.target).toEqual({ kind: "station", stationId: crateId });
  });

  it("passes the predicted body, my slot, the level, the snapshot tables and the level's menu", () => {
    const runtime = runtimeWith({ x: 3.5, y: 2.5, facing: UP });
    new PromptTracker(runtime).update();
    const input = vi.mocked(core.promptFor).mock.calls[0]?.[0];
    expect(input?.slot).toBe(0);
    expect(input?.body).toBe(runtime.predictor?.current);
    expect(input?.level).toBe(runtime.level);
    expect(input?.items).toBe(runtime.view.itemSnaps);
    expect(input?.stations).toBe(runtime.view.stationSnaps);
    expect(input?.menu.map((r) => r.id)).toEqual(getLevel("starter-kitchen").menu);
  });

  it("recomputes only when the snapshot tick or my position or facing changed, reusing its input", () => {
    const runtime = runtimeWith({ x: 3.5, y: 2.5, facing: UP });
    const tracker = new PromptTracker(runtime);
    const first = tracker.update();
    expect(tracker.update()).toBe(first);
    expect(tracker.update()).toBe(first);
    expect(core.promptFor).toHaveBeenCalledTimes(1);

    runtime.onSnapshot(
      makeDelta(201, {
        players: [makePlayerSnap(0, { x: 350, y: 250, facing: UP }), makePlayerSnap(1)],
      }),
    );
    tracker.update();
    expect(core.promptFor).toHaveBeenCalledTimes(2);

    const body = runtime.predictor?.current as { facing: number };
    body.facing = 0;
    const turned = tracker.update();
    expect(core.promptFor).toHaveBeenCalledTimes(3);
    expect(turned?.target).not.toEqual(first?.target);
    const calls = vi.mocked(core.promptFor).mock.calls;
    expect(calls[2]?.[0]).toBe(calls[0]?.[0]);

    tracker.invalidate();
    tracker.update();
    expect(core.promptFor).toHaveBeenCalledTimes(4);
  });

  it("offers to spray a burning floor tile, and no longer once it is out", () => {
    const extinguisher = makeItemSnap(7, { t: "held", slot: 0 }, { def: "extinguisher" });
    // Facing the free floor below, away from the crates.
    const runtime = runtimeWith({ x: 3.5, y: 2.5, facing: 64, items: [extinguisher] });
    const tracker = new PromptTracker(runtime);
    expect(tracker.update()?.prep).toBeNull();
    const players = [makePlayerSnap(0, { x: 350, y: 250, facing: 64 }), makePlayerSnap(1)];
    const burn = (tick: number, fires: [number, number, number][]) =>
      makeDelta(tick, { players, env: [{ id: "eruption", phase: 0, since: 181, fires }] });
    runtime.onSnapshot(burn(203, [[3, 3, 0]]));
    expect(tracker.update()?.prep).toBe("spray");
    runtime.onSnapshot(burn(206, []));
    expect(tracker.update()?.prep).toBeNull();
  });

  it("shows nothing while my chef is knocked out, and starts again when it is back", () => {
    const runtime = runtimeWith({ x: 3.5, y: 2.5, facing: UP });
    const tracker = new PromptTracker(runtime);
    expect(tracker.update()).not.toBeNull();
    const me = (flags: number) => makePlayerSnap(0, { x: 350, y: 250, facing: UP, flags });
    const { connected, out } = PLAYER_FLAG;
    runtime.onSnapshot(makeDelta(203, { players: [me(connected | out), makePlayerSnap(1)] }));
    expect(tracker.update()).toBeNull();
    runtime.onSnapshot(makeDelta(206, { players: [me(connected), makePlayerSnap(1)] }));
    expect(tracker.update()?.interact.kind).toBe("takeFromCrate");
  });

  describe("with a plate at its stack", () => {
    const PLATE = makeItemSnap(50, { t: "held", slot: 0 }, { def: "plate" });
    const stack = getStack();
    const at = { x: stack.x + 0.5, y: stack.y + stack.dy + 0.5, facing: stack.dy > 0 ? UP : 64 };
    const me = makePlayerSnap(0, { x: at.x * 100, y: at.y * 100, facing: at.facing });
    const step = (
      runtime: MatchRuntime,
      tick: number,
      items: ItemSnap[] = [],
      removedItems: number[] = [],
    ): void => {
      const players = [me, makePlayerSnap(1)];
      runtime.onSnapshot(makeDelta(tick, { players, items, removedItems }));
    };

    it("offers to put it back only 30 ticks after the snapshot that brought it", () => {
      const runtime = runtimeWith(at);
      const tracker = new PromptTracker(runtime);
      tracker.update();
      step(runtime, 203, [PLATE]);
      expect(tracker.update()?.interact).toEqual({ kind: "reject", reason: "not_accepted" });
      step(runtime, 232);
      expect(tracker.update()?.interact).toEqual({ kind: "reject", reason: "not_accepted" });
      step(runtime, 233);
      expect(tracker.update()?.interact).toEqual({ kind: "putDown" });
      // Another plate starts the time again.
      step(runtime, 236, [makeItemSnap(51, { t: "held", slot: 0 }, { def: "plate" })], [PLATE.id]);
      expect(tracker.update()?.interact.kind).toBe("reject");
    });

    it("takes a plate that was held from the start (a rejoin) as taken long ago", () => {
      const runtime = runtimeWith({ ...at, items: [PLATE] });
      expect(new PromptTracker(runtime).update()?.interact).toEqual({ kind: "putDown" });
    });
  });

  it("gives null during the countdown", () => {
    const runtime = runtimeWith({ x: 3.5, y: 2.5, facing: UP, startsAtTick: 400 });
    expect(runtime.phase).toBe("countdown");
    expect(new PromptTracker(runtime).update()).toBeNull();
  });

  it("gives null for a user with no slot (a spectator)", () => {
    const runtime = runtimeWith({
      x: 3.5,
      y: 2.5,
      facing: UP,
      user: "00000000-0000-4000-8000-0000000000ff",
    });
    expect(runtime.mySlot).toBe(-1);
    expect(new PromptTracker(runtime).update()).toBeNull();
  });

  it("gives null once my chef is no longer in the snapshot (removed) and after the match ends", () => {
    const runtime = runtimeWith({ x: 3.5, y: 2.5, facing: UP });
    const tracker = new PromptTracker(runtime);
    expect(tracker.update()).not.toBeNull();
    runtime.onSnapshot(makeDelta(201, { players: [makePlayerSnap(1)] }));
    expect(tracker.update()).toBeNull();

    const other = runtimeWith({ x: 3.5, y: 2.5, facing: UP });
    const t2 = new PromptTracker(other);
    expect(t2.update()).not.toBeNull();
    other.onEnd({
      matchId: other.start.matchId,
      levelId: "starter-kitchen",
      playerCount: 2,
      score: 0,
      stars: 0,
      served: 0,
      expired: 0,
      bestCombo: 1,
      durationSeconds: 240,
      players: [],
    } as unknown as Parameters<MatchRuntime["onEnd"]>[0]);
    expect(other.phase).toBe("ended");
    expect(t2.update()).toBeNull();
  });

  it("says how a throw made now would end, and nothing with empty hands or once I am out", () => {
    const held = makeItemSnap(40, { t: "held", slot: 0 }, { def: "pork" });
    const empty = new PromptTracker(runtimeWith({ x: 3.5, y: 2.5, facing: UP }));
    empty.update();
    expect(empty.throwAim).toBeNull();

    // Facing +x with the other chef two tiles on, first with its back to me, then facing me.
    const runtime = runtimeWith({ x: 3.5, y: 2.5, facing: 0, items: [held] });
    const tracker = new PromptTracker(runtime);
    tracker.update();
    expect(tracker.throwAim).not.toBeNull();
    const me = makePlayerSnap(0, { x: 350, y: 250, facing: 0 });
    const mate = { x: 550, y: 250 };
    runtime.onSnapshot(
      makeDelta(201, { players: [me, makePlayerSnap(1, { ...mate, facing: 0 })] }),
    );
    tracker.update();
    expect(tracker.throwAim).not.toEqual({ by: "chef", slot: 1 });
    runtime.onSnapshot(
      makeDelta(202, { players: [me, makePlayerSnap(1, { ...mate, facing: 128 })] }),
    );
    tracker.update();
    expect(tracker.throwAim).toEqual({ by: "chef", slot: 1 });

    runtime.onSnapshot(
      makeDelta(203, {
        players: [{ ...me, flags: me.flags | PLAYER_FLAG.out }, makePlayerSnap(1, mate)],
      }),
    );
    expect(tracker.update()).toBeNull();
    expect(tracker.throwAim).toBeNull();
  });
});
