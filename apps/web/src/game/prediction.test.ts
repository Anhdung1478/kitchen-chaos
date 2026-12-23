import { getLevel } from "@kc/game-content";
import { loadLevel } from "@kc/game-core";
import { describe, expect, it } from "vitest";
import { PLAYER_FLAG } from "../net/protocol";
import type { InputMsg, PlayerSnap } from "../net/protocol";
import {
  bodyFromOwnSnap,
  createPredictionWorld,
  stepBody,
  type ChefBody,
  type PredictionWorld,
} from "./coreAdapter";
import type { InputFrame } from "./inputSampler";
import { lerpAngle } from "./interpolation";
import {
  buildInputMsg,
  Predictor,
  RECONCILE_EPS,
  SMOOTH_MS,
  SNAP_DIST,
  type Reconciliation,
} from "./prediction";
import { FakeServer, ownSnapOf } from "./testing/fakeServer";
import {
  fixedLink,
  jitteredLink,
  runScenario,
  stalledLink,
  wanderScript,
  type LinkPlan,
  type ReconcileRecord,
} from "./testing/matchHarness";

const TICK_MS = 1000 / 60;

function makeWorld(): PredictionWorld {
  return createPredictionWorld(loadLevel(getLevel("starter-kitchen"), 2));
}

/** The centre of spawns[0], at rest, facing down. */
function spawnBody(world: PredictionWorld): ChefBody {
  const s = world.level.spawns[0];
  if (s === undefined) throw new Error("no spawn 0");
  return {
    x: s.x + 0.5,
    y: s.y + 0.5,
    vx: 0,
    vy: 0,
    facing: 64,
    dashTicks: 0,
    dashCooldownTicks: 0,
  };
}

function frame(mx: -1 | 0 | 1, my: -1 | 0 | 1, extra: Partial<InputFrame> = {}): InputFrame {
  return { mx, my, dash: false, interact: false, throw: false, prep: false, ...extra };
}

const STOP = frame(0, 0);

/** Straight lines, diagonals, wall slides, two dashes and stops: 600 ticks. */
function exactScript(): InputFrame[] {
  const s: InputFrame[] = [];
  const hold = (n: number, f: InputFrame): void => {
    for (let i = 0; i < n; i++) s.push(f);
  };
  hold(50, frame(1, 0)); // right along row 2
  hold(30, STOP);
  hold(40, frame(0, 1)); // down, toward the island
  hold(40, frame(-1, -1)); // diagonal up-left, into the top wall: slides left along it
  hold(30, frame(-1, 0, { prep: true })); // left into the corner
  s.push(frame(1, 1, { dash: true })); // dash 1: down-right
  hold(40, frame(1, 1));
  hold(30, STOP);
  hold(40, frame(0, -1)); // up into the top wall
  hold(50, frame(1, -1)); // slide right along the top wall
  s.push(frame(0, 1, { dash: true, interact: true })); // dash 2: down, into the island
  hold(60, frame(0, 1));
  hold(50, frame(-1, 1)); // slide along the island
  hold(40, frame(1, 0, { throw: true }));
  hold(600 - s.length, STOP);
  return s;
}

function pose(): { x: number; y: number; facing: number } {
  return { x: 0, y: 0, facing: 0 };
}

/** A predictor and a FakeServer with `delay` ticks of input latency and zero snapshot latency. */
class Rig {
  readonly world = makeWorld();
  readonly predictor: Predictor;
  readonly server: FakeServer;
  readonly sent: InputMsg[] = [];
  serverTicks = 0;
  clientTicks = 0;
  private readonly inflight: { at: number; msg: InputMsg }[] = [];

  constructor(readonly delay = 6) {
    const initial = spawnBody(this.world);
    this.predictor = new Predictor({ world: this.world, initial, firstSeq: 1, snapshotTick: 0 });
    this.server = new FakeServer(this.world, initial);
  }

  now(): number {
    return this.clientTicks * TICK_MS;
  }

  /** The client steps one input; it reaches the server `delay` server ticks later. */
  step(f: InputFrame, extraDelay = 0): InputMsg {
    this.clientTicks += 1;
    const msg = this.predictor.step(f);
    this.sent.push(msg);
    this.inflight.push({ at: this.serverTicks + this.delay + extraDelay, msg });
    return msg;
  }

  /** One server tick, after delivering the inputs due; returns a snapshot every 3rd tick. */
  tick(): { own: PlayerSnap; ack: number } | null {
    for (let i = 0; i < this.inflight.length;) {
      const item = this.inflight[i]!;
      if (item.at <= this.serverTicks) {
        this.server.receive(item.msg);
        this.inflight.splice(i, 1);
      } else i++;
    }
    this.server.tick();
    this.serverTicks += 1;
    return this.serverTicks % 3 === 0
      ? { own: this.server.ownSnap(), ack: this.server.ack() }
      : null;
  }

  /** The body the test computes on its own: the snapshot, then every sent input with seq > ack. */
  replay(own: PlayerSnap, ack: number): ChefBody {
    const b = bodyFromOwnSnap(own);
    for (const m of this.sent) if (m.seq > ack) stepBody(b, m, this.world);
    return b;
  }
}

describe("buildInputMsg", () => {
  it("omits false press flags and always carries prep", () => {
    expect(
      buildInputMsg(7, { mx: 1, my: -1, dash: false, interact: true, throw: false, prep: false }),
    ).toStrictEqual({ seq: 7, mx: 1, my: -1, prep: false, interact: true });
    expect(
      buildInputMsg(8, { mx: 0, my: 0, dash: true, interact: false, throw: true, prep: true }),
    ).toStrictEqual({ seq: 8, mx: 0, my: 0, prep: true, dash: true, throw: true });
  });
});

describe("Predictor: a knocked-out chef", () => {
  const OUT = PLAYER_FLAG.connected | PLAYER_FLAG.out;
  const outSnap: PlayerSnap = { slot: 0, x: 250, y: 250, facing: 64, flags: OUT };
  const backSnap: PlayerSnap = { ...outSnap, flags: PLAYER_FLAG.connected };
  const AT_SPAWN = { x: 2.5, y: 2.5, vx: 0, vy: 0, facing: 64, dashTicks: 0, dashCooldownTicks: 0 };

  function walking(): { p: Predictor; world: PredictionWorld } {
    const world = makeWorld();
    const p = new Predictor({ world, initial: spawnBody(world), firstSeq: 1, snapshotTick: 0 });
    for (let i = 0; i < 20; i++) p.step(frame(1, 0));
    return { p, world };
  }

  function drawn(p: Predictor, nowMs: number): { x: number; y: number } {
    const pose = { x: 0, y: 0, facing: 0 };
    p.renderPose(0.5, nowMs, pose);
    return { x: pose.x, y: pose.y };
  }

  it("goes to the snapshot's place at once and stays there, while inputs are still numbered", () => {
    const { p } = walking();
    const r = p.reconcile(outSnap, 12, 1000, 12);
    expect(r).toMatchObject({ kind: "snapped", replayed: 0 });
    expect(p.current).toEqual(AT_SPAWN);
    expect(p.previous).toEqual(AT_SPAWN);
    expect(drawn(p, 1000)).toEqual({ x: 2.5, y: 2.5 });
    expect(p.pendingCount()).toBe(8);
    expect(p.step(frame(1, 0, { dash: true })).seq).toBe(21);
    expect(p.pendingCount()).toBe(9);
    expect(p.predictedTick()).toBe(21);
    expect(p.current).toEqual(AT_SPAWN);
    expect(p.reconcile(outSnap, 15, 1050, 15)).toEqual({ kind: "none", error: 0, replayed: 0 });
    expect(p.lastAck).toBe(15);
    expect(p.pendingCount()).toBe(6);
  });

  it("shows a short jump at once too, without what is left of an earlier blend", () => {
    const { p } = walking();
    const near = p.current.x * 100 + 30;
    const y = p.current.y * 100;
    expect(p.reconcile({ ...backSnap, x: near, y }, 20, 1000, 20).kind).toBe("smoothed");
    const place = { ...outSnap, x: near + 20, y };
    expect(p.reconcile(place, 20, 1010, 23).kind).toBe("snapped");
    expect(drawn(p, 1010).x).toBeCloseTo(place.x / 100, 12);
  });

  it("comes back at the place of the first snapshot without the flag, with the newer inputs replayed", () => {
    const { p, world } = walking();
    p.reconcile(outSnap, 12, 1000, 12);
    const sent = [frame(1, 0), frame(0, 1)].map((f) => p.step(f));
    const r = p.reconcile(backSnap, 20, 1050, 20);
    expect(r).toMatchObject({ kind: "snapped", replayed: 2 });
    const expected: ChefBody = { ...AT_SPAWN };
    for (const msg of sent) stepBody(expected, msg, world);
    expect(p.current).toEqual(expected);
    expect(p.previous).toEqual(expected);
    // and predicts as usual
    const msg = p.step(frame(1, 0));
    stepBody(expected, msg, world);
    expect(p.current).toEqual(expected);
    expect(p.reconcile(ownSnapOf(0, expected), 23, 1100, 23).kind).toBe("none");
  });

  it("counts the return as a jump even when the chef stands still", () => {
    const { p } = walking();
    p.reconcile(outSnap, 20, 1000, 20);
    expect(p.reconcile(backSnap, 20, 1050, 23)).toEqual({ kind: "snapped", error: 0, replayed: 0 });
    expect(p.reconcile(backSnap, 20, 1100, 26).kind).toBe("none");
  });

  it("starts out when its keyframe says so", () => {
    const world = makeWorld();
    const p = new Predictor({ world, initial: AT_SPAWN, firstSeq: 1, snapshotTick: 0, out: true });
    p.step(frame(1, 0));
    expect(p.current).toEqual(AT_SPAWN);
    p.reconcile(backSnap, 0, 1000, 3);
    expect(p.current.x).toBeGreaterThan(2.5);
  });

  it("takes the news of the knock-out even when the ring has lost inputs", () => {
    const world = makeWorld();
    const initial = spawnBody(world);
    const p = new Predictor({ world, initial, firstSeq: 1, snapshotTick: 0, capacity: 4 });
    for (let i = 0; i < 10; i++) p.step(frame(1, 0));
    expect(p.reconcile(outSnap, 2, 1000, 2).kind).toBe("snapped");
    expect(p.current).toEqual(AT_SPAWN);
    // The return needs the inputs after the ack: it waits for an ack within the ring.
    expect(p.reconcile(backSnap, 3, 1050, 3).kind).toBe("waiting");
    expect(p.current).toEqual(AT_SPAWN);
    expect(p.reconcile(backSnap, 6, 1100, 6).kind).toBe("snapped");
  });
});

describe("Predictor.step", () => {
  it("numbers the inputs from firstSeq and moves the chef at once", () => {
    const world = makeWorld();
    const initial = spawnBody(world);
    const p = new Predictor({ world, initial, firstSeq: 1, snapshotTick: 0 });
    expect(p.nextSeq()).toBe(1);
    expect(p.lastAck).toBe(0);
    const msg = p.step(frame(1, 1));
    expect(msg).toStrictEqual({ seq: 1, mx: 1, my: 1, prep: false });
    expect(p.nextSeq()).toBe(2);
    expect(p.pendingCount()).toBe(1);
    expect(p.previous).toEqual(initial);
    const expected = { ...initial };
    stepBody(expected, msg, world);
    expect(p.current).toEqual(expected);
  });

  it("copies the initial body", () => {
    const world = makeWorld();
    const initial = spawnBody(world);
    const p = new Predictor({ world, initial, firstSeq: 1, snapshotTick: 0 });
    initial.x = 7;
    expect(p.current.x).toBe(3.5);
    expect(p.previous.x).toBe(3.5);
  });

  it("rejoin: firstSeq 413 (keyframe ack 412) numbers 413, then 414", () => {
    const world = makeWorld();
    const p = new Predictor({ world, initial: spawnBody(world), firstSeq: 413, snapshotTick: 0 });
    expect(p.lastAck).toBe(412);
    expect(p.step(STOP).seq).toBe(413);
    expect(p.step(STOP).seq).toBe(414);
    expect(p.pendingCount()).toBe(2);
  });

  it("overflow: 300 steps keep the newest 256; an ack before the kept inputs waits, one at their edge replays them", () => {
    const world = makeWorld();
    const initial = spawnBody(world);
    const p = new Predictor({ world, initial, firstSeq: 1, snapshotTick: 0 });
    const sent: InputMsg[] = [];
    for (let i = 0; i < 300; i++) sent.push(p.step(frame(i % 50 < 25 ? 1 : -1, 0)));
    expect(p.pendingCount()).toBe(256);
    const current = { ...p.current };
    const previous = { ...p.previous };
    // Seq 1…44 were overwritten: a snapshot acknowledging less than 44 cannot be replayed honestly.
    for (const ack of [0, 20, 43]) {
      let r: Reconciliation | undefined;
      expect(() => {
        r = p.reconcile({ slot: 0, x: 350, y: 350, facing: 64, flags: 0 }, ack, 0, 0);
      }).not.toThrow();
      expect(r).toEqual({ kind: "waiting", error: 0, replayed: 0 });
      expect(p.current).toEqual(current);
      expect(p.previous).toEqual(previous);
      expect(p.lastAck).toBe(0);
      expect(p.pendingCount()).toBe(256);
    }
    // Ack 44 reaches the kept window: the snapshot plus seq 45…300.
    const r = p.reconcile({ slot: 0, x: 350, y: 350, facing: 64, flags: 0 }, 44, 0, 0);
    expect(r.replayed).toBe(256);
    const expected = { ...initial };
    for (const m of sent.slice(44)) stepBody(expected, m, world);
    expect(r.kind).toBe("smoothed");
    expect(p.current).toEqual(expected);
    expect(p.lastAck).toBe(44);
  });

  it("a capacity option sizes the ring", () => {
    const world = makeWorld();
    const p = new Predictor({
      world,
      initial: spawnBody(world),
      firstSeq: 1,
      snapshotTick: 0,
      capacity: 4,
    });
    for (let i = 0; i < 10; i++) p.step(STOP);
    expect(p.pendingCount()).toBe(4); // seq 7…10 kept, 1…6 overwritten
    expect(p.reconcile({ slot: 0, x: 250, y: 250, facing: 64, flags: 0 }, 2, 0, 0).kind).toBe(
      "waiting",
    );
    expect(p.reconcile({ slot: 0, x: 250, y: 250, facing: 64, flags: 0 }, 6, 0, 0).replayed).toBe(
      4,
    );
    expect(p.reconcile({ slot: 0, x: 250, y: 250, facing: 64, flags: 0 }, 8, 0, 0).replayed).toBe(
      2,
    );
    expect(p.reconcile({ slot: 0, x: 250, y: 250, facing: 64, flags: 0 }, 2, 0, 0).kind).toBe(
      "stale",
    );
  });

  it.each([0, 1.5, Number.NaN, -3])("rejects capacity %s", (capacity) => {
    const world = makeWorld();
    expect(
      () =>
        new Predictor({ world, initial: spawnBody(world), firstSeq: 1, snapshotTick: 0, capacity }),
    ).toThrow(/capacity must be an integer ≥ 1/);
  });

  it("capacity 1 keeps only the newest input", () => {
    const world = makeWorld();
    const p = new Predictor({
      world,
      initial: spawnBody(world),
      firstSeq: 1,
      snapshotTick: 0,
      capacity: 1,
    });
    p.step(frame(1, 0));
    p.step(frame(1, 0));
    expect(p.pendingCount()).toBe(1);
    expect(p.reconcile({ slot: 0, x: 250, y: 250, facing: 64, flags: 0 }, 0, 0, 0).kind).toBe(
      "waiting",
    );
    expect(p.reconcile({ slot: 0, x: 250, y: 250, facing: 64, flags: 0 }, 1, 0, 0).replayed).toBe(
      1,
    );
  });
});

describe("Predictor.reconcile", () => {
  it("exact agreement: 600 scripted ticks, 6 ticks of input delay, every reconciliation none", () => {
    const rig = new Rig(6);
    const script = exactScript();
    const lastSeq = script.length;
    const kinds = new Set<string>();
    let maxError = 0;
    let compared = false;
    for (let t = 0; t < script.length + 12; t++) {
      if (t < script.length) rig.step(script[t]!);
      const snap = rig.tick();
      if (snap !== null) {
        const r = rig.predictor.reconcile(snap.own, snap.ack, rig.now(), 0);
        kinds.add(r.kind);
        maxError = Math.max(maxError, r.error);
      }
      if (!compared && rig.server.ack() === lastSeq) {
        compared = true;
        const c = rig.predictor.current;
        const s = rig.server.body();
        expect(c.x).toBe(s.x);
        expect(c.y).toBe(s.y);
        expect(c.vx).toBe(s.vx);
        expect(c.vy).toBe(s.vy);
        expect(c.facing).toBe(s.facing);
        expect(c.dashTicks).toBe(s.dashTicks);
        expect(c.dashCooldownTicks).toBe(s.dashCooldownTicks);
      }
    }
    expect(compared).toBe(true);
    expect([...kinds]).toEqual(["none"]);
    expect(maxError).toBeLessThan(1e-9);
  });

  it("forced correction: teleport 0.3 → smoothed, current = the independent replay, offset decays over SMOOTH_MS", () => {
    const rig = new Rig(6);
    const script = exactScript();
    let checked = false;
    for (let t = 0; t < 260 && !checked; t++) {
      rig.step(script[t]!);
      if (rig.serverTicks === 200) rig.server.teleport(0.3, 0);
      const snap = rig.tick();
      if (snap === null) continue;
      const now = rig.now();
      const before = pose();
      rig.predictor.renderPose(1, now, before);
      const beforeMid = pose();
      rig.predictor.renderPose(0.5, now, beforeMid);
      const r = rig.predictor.reconcile(snap.own, snap.ack, now, 0);
      if (rig.serverTicks <= 200) {
        expect(r.kind).toBe("none");
        continue;
      }
      expect(r.kind).toBe("smoothed");
      expect(r.error).toBeGreaterThan(RECONCILE_EPS);
      expect(r.replayed).toBe(rig.sent.filter((m) => m.seq > snap.ack).length);
      expect(rig.predictor.current).toEqual(rig.replay(snap.own, snap.ack));
      expect(rig.predictor.lastAck).toBe(snap.ack);
      const cur = rig.predictor.current;
      const at = pose();
      rig.predictor.renderPose(1, now, at);
      expect(at.x).toBeCloseTo(before.x, 12);
      expect(at.y).toBeCloseTo(before.y, 12);
      // Between steps too: previous moved with current, so any alpha still draws the old pose.
      rig.predictor.renderPose(0.5, now, at);
      expect(at.x).toBeCloseTo(beforeMid.x, 12);
      expect(at.y).toBeCloseTo(beforeMid.y, 12);
      rig.predictor.renderPose(1, now + SMOOTH_MS / 2, at);
      expect(at.x).toBeCloseTo((before.x + cur.x) / 2, 12);
      expect(at.y).toBeCloseTo((before.y + cur.y) / 2, 12);
      rig.predictor.renderPose(1, now + SMOOTH_MS, at);
      expect(at.x).toBe(cur.x);
      expect(at.y).toBe(cur.y);
      rig.predictor.renderPose(1, now + 5 * SMOOTH_MS, at);
      expect(at.x).toBe(cur.x);
      checked = true;
    }
    expect(checked).toBe(true);
  });

  it("snap: teleport 2 → snapped, rendered at current at once", () => {
    const rig = new Rig(0);
    for (let i = 0; i < 6; i++) {
      rig.step(STOP);
      rig.tick();
    }
    rig.server.teleport(2, 0);
    rig.step(STOP);
    rig.tick();
    rig.step(STOP);
    rig.tick();
    rig.step(STOP);
    const snap = rig.tick()!;
    const r = rig.predictor.reconcile(snap.own, snap.ack, rig.now(), 0);
    expect(r.kind).toBe("snapped");
    expect(r.error).toBeGreaterThan(SNAP_DIST);
    expect(rig.predictor.current).toEqual(rig.replay(snap.own, snap.ack));
    const at = pose();
    for (const alpha of [0, 0.5, 1]) {
      rig.predictor.renderPose(alpha, rig.now(), at);
      expect(at.x).toBe(rig.predictor.current.x);
      expect(at.y).toBe(rig.predictor.current.y);
    }
  });

  it("below the threshold: teleport 0.03 → none, current unchanged, no offset", () => {
    const rig = new Rig(0);
    for (let i = 0; i < 6; i++) {
      rig.step(STOP);
      rig.tick();
    }
    rig.server.teleport(0.03, 0);
    rig.step(STOP);
    rig.tick();
    rig.step(STOP);
    rig.tick();
    rig.step(STOP);
    const snap = rig.tick()!;
    const before = { ...rig.predictor.current };
    const r = rig.predictor.reconcile(snap.own, snap.ack, rig.now(), 0);
    expect(r.kind).toBe("none");
    expect(r.error).toBeCloseTo(0.03, 9);
    expect(rig.predictor.current).toEqual(before);
    const at = pose();
    rig.predictor.renderPose(1, rig.now(), at);
    expect(at.x).toBe(before.x);
    expect(at.y).toBe(before.y);
  });

  it("burst of delayed snapshots: 10 held for 30 ticks reconcile none; one reconcile of the last gives the same current", () => {
    const rig = new Rig(6);
    const twin = new Predictor({
      world: rig.world,
      initial: spawnBody(rig.world),
      firstSeq: 1,
      snapshotTick: 0,
    });
    const script = exactScript();
    const held: { own: PlayerSnap; ack: number }[] = [];
    for (let t = 0; t < 120; t++) {
      const f = script[t]!;
      rig.step(f);
      twin.step(f);
      const snap = rig.tick();
      if (snap === null) continue;
      if (t < 90) {
        rig.predictor.reconcile(snap.own, snap.ack, rig.now(), 0);
        twin.reconcile(snap.own, snap.ack, rig.now(), 0);
      } else held.push(snap);
    }
    expect(held).toHaveLength(10);
    for (const snap of held) {
      expect(rig.predictor.reconcile(snap.own, snap.ack, rig.now(), 0).kind).toBe("none");
      expect(rig.predictor.pendingCount()).toBe(
        rig.predictor.nextSeq() - 1 - rig.predictor.lastAck,
      );
    }
    const last = held[held.length - 1]!;
    expect(twin.reconcile(last.own, last.ack, rig.now(), 0).kind).toBe("none");
    expect(twin.current).toEqual(rig.predictor.current);
    expect(twin.lastAck).toBe(rig.predictor.lastAck);
    expect(twin.pendingCount()).toBe(rig.predictor.pendingCount());
  });

  it("stale ack: ack 50 then ack 40 → stale, nothing changes", () => {
    const rig = new Rig(0);
    const script = exactScript();
    const byAck = new Map<number, PlayerSnap>();
    for (let t = 0; t < 70; t++) {
      rig.step(script[t]!);
      rig.tick();
      byAck.set(rig.server.ack(), rig.server.ownSnap());
    }
    expect(rig.predictor.reconcile(byAck.get(50)!, 50, rig.now(), 0).kind).toBe("none");
    const current = { ...rig.predictor.current };
    const previous = { ...rig.predictor.previous };
    const pending = rig.predictor.pendingCount();
    const r = rig.predictor.reconcile(byAck.get(40)!, 40, rig.now(), 0);
    expect(r).toEqual({ kind: "stale", error: 0, replayed: 0 });
    expect(rig.predictor.current).toEqual(current);
    expect(rig.predictor.previous).toEqual(previous);
    expect(rig.predictor.lastAck).toBe(50);
    expect(rig.predictor.pendingCount()).toBe(pending);
    // The same ack again is not stale (a duplicate): it reconciles to none.
    expect(rig.predictor.reconcile(byAck.get(50)!, 50, rig.now(), 0).kind).toBe("none");
  });

  it("late input on the server: the chef waits for it, every reconciliation none", () => {
    const rig = new Rig(6);
    for (let t = 0; t < 150; t++) {
      // Input 60 reaches the server one tick late: for one tick its queue is empty.
      rig.step(frame(t < 100 ? 1 : 0, 0), t === 59 ? 1 : 0);
      const snap = rig.tick();
      if (snap === null) continue;
      const r = rig.predictor.reconcile(snap.own, snap.ack, rig.now(), 0);
      expect(r.kind).toBe("none");
      expect(r.error).toBeLessThan(EXACT);
    }
  });

  it("an ack beyond every sent input is read as the last seq sent, so later real acks still count", () => {
    const world = makeWorld();
    const p = new Predictor({ world, initial: spawnBody(world), firstSeq: 1, snapshotTick: 0 });
    p.step(STOP);
    expect(p.nextSeq()).toBe(2);
    const r = p.reconcile({ slot: 0, x: 550, y: 350, facing: 64, flags: 0 }, 9, 0, 0);
    expect(r.kind).toBe("snapped");
    expect(r.replayed).toBe(0);
    expect(p.pendingCount()).toBe(0);
    expect(p.lastAck).toBe(1);
    expect(p.current.x).toBe(5.5);
    // The next real acks (2, then 3) are reconciled, not stale.
    p.step(STOP);
    p.step(STOP);
    expect(p.reconcile({ slot: 0, x: 550, y: 350, facing: 64, flags: 0 }, 2, 0, 0).kind).toBe(
      "none",
    );
    expect(p.lastAck).toBe(2);
    expect(p.pendingCount()).toBe(1);
    expect(p.reconcile({ slot: 0, x: 550, y: 350, facing: 64, flags: 0 }, 3, 0, 0).kind).toBe(
      "none",
    );
    expect(p.lastAck).toBe(3);
  });

  it("end-of-match settle: ack = nextSeq() − 1 drops every pending input and lands on the snapshot", () => {
    const rig = new Rig(6);
    for (let t = 0; t < 60; t++) {
      rig.step(frame(1, 0));
      const snap = rig.tick();
      if (snap !== null) rig.predictor.reconcile(snap.own, snap.ack, rig.now(), 0);
    }
    // The server stops here: the 6 inputs in flight are never applied.
    const own = rig.server.ownSnap();
    expect(rig.server.ack()).toBe(54);
    const p = rig.predictor;
    const r = p.reconcile(own, p.nextSeq() - 1, rig.now(), 0);
    expect(r.kind).toBe("smoothed");
    expect(r.replayed).toBe(0);
    expect(p.pendingCount()).toBe(0);
    expect(p.lastAck).toBe(60);
    expect(p.current).toEqual(bodyFromOwnSnap(own));
    const at = pose();
    p.renderPose(1, rig.now() + 2 * SMOOTH_MS, at);
    expect(at.x).toBe(own.x / 100);
    expect(at.y).toBe(own.y / 100);
    // A late snapshot with the server's real ack is now stale.
    expect(p.reconcile(own, 54, rig.now(), 0).kind).toBe("stale");
  });

  it("none adopts the server's facing and dash timers, and keeps its own position", () => {
    const rig = new Rig(0);
    for (let t = 0; t < 30; t++) {
      rig.step(frame(0, -1)); // pinned against the top wall
      rig.tick();
    }
    // A dash into the wall that the server never receives (stepped past the rig: not sent).
    rig.predictor.step(frame(0, -1, { dash: true }));
    expect(rig.predictor.current.dashCooldownTicks).toBe(35); // 36, less this tick
    rig.tick();
    rig.step(frame(0, -1));
    rig.tick();
    rig.step(frame(0, -1));
    const snap = rig.tick()!;
    const before = { ...rig.predictor.current };
    const r = rig.predictor.reconcile(snap.own, snap.ack, rig.now(), 0);
    expect(r.kind).toBe("none");
    expect(rig.predictor.current.dashCooldownTicks).toBe(0);
    expect(rig.predictor.current.dashTicks).toBe(0);
    expect(rig.predictor.current.x).toBe(before.x);
    expect(rig.predictor.current.y).toBe(before.y);
    expect(rig.predictor.current.vx).toBe(before.vx);
    expect(rig.predictor.current.vy).toBe(before.vy);
  });

  it("back-to-back smoothed corrections keep the rendered pose continuous", () => {
    const world = makeWorld();
    const p = new Predictor({ world, initial: spawnBody(world), firstSeq: 1, snapshotTick: 0 });
    const at = pose();
    const before = pose();
    let ack = 0;
    for (const [i, x] of [360, 370, 345].entries()) {
      p.step(STOP);
      ack += 1;
      const now = 1000 + i * 30;
      p.renderPose(1, now, before);
      expect(p.reconcile({ slot: 0, x, y: 350, facing: 64, flags: 0 }, ack, now, 0).kind).toBe(
        "smoothed",
      );
      p.renderPose(1, now, at);
      expect(at.x).toBeCloseTo(before.x, 12);
      expect(at.y).toBeCloseTo(before.y, 12);
    }
    p.renderPose(1, 1060 + SMOOTH_MS, at);
    expect(at.x).toBe(3.45);
  });
});

describe("Predictor.renderPose", () => {
  it("is the midpoint of previous and current at alpha 0.5 with no offset", () => {
    const world = makeWorld();
    const p = new Predictor({ world, initial: spawnBody(world), firstSeq: 1, snapshotTick: 0 });
    for (let i = 0; i < 10; i++) p.step(frame(1, 1));
    const at = pose();
    p.renderPose(0.5, 0, at);
    expect(at.x).toBeCloseTo((p.previous.x + p.current.x) / 2, 12);
    expect(at.y).toBeCloseTo((p.previous.y + p.current.y) / 2, 12);
    p.renderPose(0, 0, at);
    expect(at.x).toBe(p.previous.x);
    p.renderPose(1, 0, at);
    expect(at.x).toBe(p.current.x);
  });

  it("turns the short way: facing byte 249 → 7 at 0.5 is ≈ 0 rad", () => {
    const world = makeWorld();
    const initial = { ...spawnBody(world), facing: 249 };
    const p = new Predictor({ world, initial, firstSeq: 1, snapshotTick: 0 });
    // A small correction adopts the snapshot's facing 7 and keeps previous (facing 249).
    expect(p.reconcile({ slot: 0, x: 360, y: 350, facing: 7, flags: 0 }, 0, 0, 0).kind).toBe(
      "smoothed",
    );
    expect(p.previous.facing).toBe(249);
    expect(p.current.facing).toBe(7);
    const at = pose();
    p.renderPose(0.5, 0, at);
    expect(at.facing).toBeCloseTo(0, 12);
    p.renderPose(1, 0, at);
    expect(at.facing).toBeCloseTo(lerpAngle(0, (7 * 2 * Math.PI) / 256, 1), 12);
  });

  it("does not allocate its result: it writes into out", () => {
    const world = makeWorld();
    const p = new Predictor({ world, initial: spawnBody(world), firstSeq: 1, snapshotTick: 0 });
    const out = pose();
    p.renderPose(1, 0, out);
    expect(out).toEqual({ x: 3.5, y: 3.5, facing: Math.PI / 2 });
  });
});

describe("Predictor state is never shared", () => {
  it("current and previous are distinct objects that step and reconcile update in place", () => {
    const world = makeWorld();
    const p = new Predictor({ world, initial: spawnBody(world), firstSeq: 1, snapshotTick: 0 });
    const cur = p.current;
    const prev = p.previous;
    expect(cur).not.toBe(prev);
    p.step(frame(1, 0));
    p.reconcile({ slot: 0, x: 500, y: 350, facing: 0, flags: 0 }, 1, 0, 0);
    expect(p.current).toBe(cur);
    expect(p.previous).toBe(prev);
  });
});

// ---------------------------------------------------------------------------------------------
// Against the real simulation: game-core's createMatch / queueInput / tickMatch behind scripted
// links (testing/matchHarness). Latencies are one-way, in ticks (6 = 100 ms, 15 = 250 ms).
// ---------------------------------------------------------------------------------------------

/** The own entry of a snapshot is unrounded: all that is left is the floating-point noise of ×100, ÷100. */
const EXACT = 1e-6;

type Run = ReturnType<typeof runScenario>;

function inMatch(r: Run): ReconcileRecord[] {
  return r.reconciles.filter((x) => !x.settle);
}

function kindsOf(records: readonly ReconcileRecord[]): Record<string, number> {
  const k: Record<string, number> = {};
  for (const x of records) k[x.result.kind] = (k[x.result.kind] ?? 0) + 1;
  return k;
}

function maxOf(values: readonly number[]): number {
  return values.reduce((m, v) => Math.max(m, v), 0);
}

/** No movement before play, no input applied before tick 182, and a still chef after the end. */
function expectPhasesRespected(r: Run): void {
  expect(r.movedBeforeStart).toBe(false);
  expect(r.firstStepAt).toBeGreaterThanOrEqual(r.startsAtTick);
  expect(r.firstAppliedTick).toBeGreaterThanOrEqual(r.startsAtTick + 1);
  // After the end the chef settles on the server's final position within SMOOTH_MS, then stays.
  const settled = r.renderAfterEnd.slice(Math.ceil(SMOOTH_MS / TICK_MS) + 1);
  expect(settled.length).toBeGreaterThan(10);
  for (const p of settled) {
    expect(p).toEqual(settled[0]);
    expect(Math.hypot(p.x - r.serverBody.x, p.y - r.serverBody.y)).toBeLessThanOrEqual(
      RECONCILE_EPS,
    );
  }
}

const f = (mx: -1 | 0 | 1, my: -1 | 0 | 1, dash = false): InputFrame => frame(mx, my, { dash });

/** Diagonals into each wall of the room in turn: long wall slides and corners. */
function wallSlideScript(i: number): InputFrame {
  const p = i % 400;
  return p < 100 ? f(1, -1) : p < 200 ? f(1, 1) : p < 300 ? f(-1, 1) : f(-1, -1);
}

/** A dash every 40 ticks, each in a new direction, into walls, corners and the island. */
function dashScript(i: number): InputFrame {
  const dirs: readonly (readonly [-1 | 0 | 1, -1 | 0 | 1])[] = [
    [-1, -1],
    [1, 0],
    [1, 1],
    [0, -1],
    [-1, 1],
    [1, -1],
    [-1, 0],
    [0, 1],
  ];
  const [mx, my] = dirs[Math.floor(i / 40) % dirs.length]!;
  return f(mx, my, i % 40 === 20);
}

describe("prediction against the real simulation", () => {
  it("zero latency, 4500 seeded ticks: every reconciliation none, the prediction exact", () => {
    const r = runScenario({ link: fixedLink(1, 0), script: wanderScript(1), durationSeconds: 75 });
    expect(r.sent).toBeGreaterThan(4400);
    expect(kindsOf(inMatch(r))).toEqual({ none: inMatch(r).length });
    expect(maxOf(inMatch(r).map((x) => x.result.error))).toBeLessThan(EXACT);
    expect(r.seqErrors.length).toBeGreaterThan(4400);
    expect(maxOf(r.seqErrors.map((e) => e.error))).toBe(0);
    expectPhasesRespected(r);
  });

  it("100 ms, a whole 240 s match: never drifts, the prediction stays exact", () => {
    const r = runScenario({
      link: fixedLink(6, 6),
      script: wanderScript(11),
      durationSeconds: 240,
    });
    expect(r.sent).toBeGreaterThan(14000);
    expect(kindsOf(inMatch(r))).toEqual({ none: inMatch(r).length });
    expect(maxOf(r.seqErrors.map((e) => e.error))).toBe(0);
    expectPhasesRespected(r);
  });

  it.each([
    ["100 ms", 6, [2, 3, 5, 8]],
    ["250 ms", 15, [1, 3, 7, 8]],
  ] as const)("%s, seeded wandering: no corrections, exact", (_, delay, seeds) => {
    for (const seed of seeds) {
      const r = runScenario({
        link: fixedLink(delay, delay),
        script: wanderScript(seed),
        durationSeconds: 75,
      });
      const records = inMatch(r);
      expect(kindsOf(records)).toEqual({ none: records.length });
      expect(maxOf(records.map((x) => x.result.error))).toBeLessThan(EXACT);
      expect(maxOf(r.seqErrors.map((e) => e.error))).toBe(0);
      expectPhasesRespected(r);
    }
  });

  // Minutes with a dash almost head-on into a station's corner, where a hundredth of a tile decides
  // which way round it goes: a replay from a rounded position threw the chef back by 1 to 3 tiles.
  it.each([
    ["slow-simmer", 11],
    ["night-market", 17],
    ["night-market", 21],
  ])("100 ms, dashes that clip a corner on %s (seed %i): never thrown back", (levelId, seed) => {
    const r = runScenario({
      levelId,
      link: fixedLink(6, 6),
      script: wanderScript(seed),
      durationSeconds: 60,
    });
    expect(maxOf(inMatch(r).map((x) => x.result.error))).toBeLessThan(EXACT);
    expectPhasesRespected(r);
  });

  it.each([
    ["wall slides", wallSlideScript],
    ["dashes into walls and corners", dashScript],
  ] as const)("%s at 0, 100 and 250 ms: all none, exact", (_, script) => {
    for (const delay of [0, 6, 15]) {
      const r = runScenario({ link: fixedLink(delay, delay), script, durationSeconds: 30 });
      expect(kindsOf(inMatch(r))).toEqual({ none: inMatch(r).length });
      expect(maxOf(r.seqErrors.map((e) => e.error))).toBe(0);
      expectPhasesRespected(r);
    }
  });

  it("a 500 ms stall both ways, then a burst: catch-up, blended corrections, then none again", () => {
    const stallFrom = 600;
    const r = runScenario({
      link: stalledLink(fixedLink(6, 6), stallFrom, 30),
      script: wanderScript(4),
      durationSeconds: 20,
    });
    expect(r.maxAppliedPerTick).toBe(2); // the server caught up two inputs a tick
    const during = inMatch(r).filter((x) => x.at >= stallFrom && x.at < stallFrom + 60);
    expect(during.some((x) => x.result.kind === "smoothed")).toBe(true);
    expect(inMatch(r).every((x) => x.result.kind !== "snapped")).toBe(true);
    const after = inMatch(r).filter((x) => x.at >= stallFrom + 60);
    expect(after.length).toBeGreaterThan(200);
    expect(maxOf(after.map((x) => x.result.error))).toBeLessThan(EXACT);
    const seqAfter = r.seqErrors.filter((e) => e.tick >= stallFrom + 60);
    expect(maxOf(seqAfter.map((e) => e.error))).toBeLessThan(EXACT);
    // A blended correction never moves the drawn chef faster than a dash plus its blend.
    expect(r.maxRenderStep).toBeLessThan(0.25);
    expectPhasesRespected(r);
  });

  it("dropped snapshots (every 4th) at 100 ms: all none, exact", () => {
    const link: LinkPlan = { up: (t) => [t + 6], down: (t) => (t % 12 === 0 ? [] : [t + 6]) };
    const r = runScenario({ link, script: wanderScript(2), durationSeconds: 30 });
    // 3 snapshots in 4 arrive (one per 12 ticks is lost), plus the settling reconcile.
    expect(r.reconciles.length).toBeLessThanOrEqual(Math.ceil(r.endsAtTick / 4) + 2);
    expect(kindsOf(inMatch(r))).toEqual({ none: inMatch(r).length });
    expect(maxOf(r.seqErrors.map((e) => e.error))).toBe(0);
    expectPhasesRespected(r);
  });

  it("duplicated and reordered snapshots at 100 ms: duplicates none, late ones stale, exact", () => {
    // Every 5th snapshot arrives twice; every 7th arrives after the next one.
    const link: LinkPlan = {
      up: (t) => [t + 6],
      down: (t) => (t % 15 === 0 ? [t + 6, t + 7] : t % 21 === 0 ? [t + 10] : [t + 6]),
    };
    const r = runScenario({ link, script: wanderScript(2), durationSeconds: 30 });
    const kinds = kindsOf(inMatch(r));
    expect(kinds["stale"]).toBeGreaterThan(50);
    expect((kinds["none"] ?? 0) + (kinds["stale"] ?? 0)).toBe(inMatch(r).length);
    expect(maxOf(r.seqErrors.map((e) => e.error))).toBe(0);
    expect(r.maxRenderStep).toBeLessThanOrEqual(11 / 60 + 1e-9); // never faster than a dash
    expectPhasesRespected(r);
  });

  it("a dash press lost on the way while pinned to a wall leaves no stale cooldown (100 ms)", () => {
    // Pinned against the top wall; the dash into it (input 61) never reaches the server. Thirty
    // ticks later, still inside the client's own cooldown, a dash along the wall: the server does
    // it, and so must the prediction.
    const script = (i: number): InputFrame =>
      i === 60
        ? f(0, -1, true)
        : i < 90
          ? f(0, -1)
          : i === 90
            ? f(1, 0, true)
            : i < 130
              ? f(1, 0)
              : STOP;
    const r = runScenario({
      link: fixedLink(6, 6),
      script,
      durationSeconds: 8,
      dropInput: (seq) => seq === 61,
    });
    expect(kindsOf(inMatch(r))).toEqual({ none: inMatch(r).length });
    expect(maxOf(r.seqErrors.map((e) => e.error))).toBe(0);
    expect(r.serverBody.x).toBeGreaterThan(3.5 + 2); // the server dashed along the wall
    expectPhasesRespected(r);
  });

  it("seeded arrival jitter (0–4 ticks each way) over a whole match: waits and catch-ups, all none, exact", () => {
    const r = runScenario({
      link: jitteredLink(6, 4, 1),
      script: wanderScript(21),
      durationSeconds: 240,
    });
    expect(r.maxAppliedPerTick).toBe(2); // catch-up ticks
    expect(r.waitTicks).toBeGreaterThan(1000); // ticks with an empty queue
    expect(kindsOf(inMatch(r))).toEqual({ none: inMatch(r).length });
    expect(maxOf(inMatch(r).map((x) => x.result.error))).toBeLessThan(EXACT);
    expect(maxOf(r.seqErrors.map((e) => e.error))).toBe(0);
    expect(r.maxRenderStep).toBeLessThanOrEqual(11 / 60 + 1e-9); // never faster than a dash
    expectPhasesRespected(r);
  });

  it("six inputs in one bunch after a gap, once a second at 100 ms: all none, exact", () => {
    const late = (t: number): number => (t % 60 < 6 ? 6 - (t % 60) : 0);
    const r = runScenario({
      link: { up: (t) => [t + 6 + late(t)], down: (t) => [t + 6] },
      script: wanderScript(5),
      durationSeconds: 60,
    });
    expect(r.waitTicks).toBeGreaterThan(200);
    expect(kindsOf(inMatch(r))).toEqual({ none: inMatch(r).length });
    expect(maxOf(r.seqErrors.map((e) => e.error))).toBe(0);
    expectPhasesRespected(r);
  });

  it("another chef pushing the local one at 100 ms: blended corrections only, none once apart", () => {
    // The chefs walk into each other along row 2; the local one then steps down and away.
    const script = (i: number): InputFrame => f(i < 150 ? 1 : 0, i >= 150 && i < 210 ? 1 : 0);
    const r = runScenario({
      link: fixedLink(6, 6),
      script,
      durationSeconds: 10,
      remote: (t) => ({ mx: t < 400 ? -1 : 0, my: 0 }),
    });
    const records = inMatch(r);
    const kinds = kindsOf(records);
    expect(kinds["smoothed"]).toBeGreaterThan(10);
    expect(kinds["snapped"] ?? 0).toBe(0);
    // Between two snapshots the server holds the chef back for at most 3 ticks of walking.
    expect(maxOf(records.map((x) => x.result.error))).toBeLessThanOrEqual(3 * (4.2 / 60) + 1e-9);
    // The drawn chef never moves faster than walking speed through the pushes.
    expect(r.maxRenderStep).toBeLessThan(0.1);
    const lastSmoothed = Math.max(
      ...records.filter((x) => x.result.kind === "smoothed").map((x) => x.at),
    );
    expect(records.filter((x) => x.at > lastSmoothed).every((x) => x.result.kind === "none")).toBe(
      true,
    );
    expectPhasesRespected(r);
  });
});
