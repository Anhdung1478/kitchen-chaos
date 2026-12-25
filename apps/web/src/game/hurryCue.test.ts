// The hurry cue through the match runtime: heard by whoever was in the match when the 30-second
// mark was crossed, and by nobody who arrives after it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Snapshot } from "../net/protocol";
import { useMatchHud } from "../state/matchHud";
import { audioEngine } from "./audioBridge";
import { DEFAULT_BINDINGS } from "./bindings";
import { InputSampler } from "./inputSampler";
import { MatchRuntime } from "./runtime";
import {
  TEST_USER_IDS,
  makeDelta,
  makeKeyframe,
  makeMatchStart,
  makePlayerSnap,
} from "./testing/snapshots";

const STARTS_AT = 181;
const players = () => [makePlayerSnap(0), makePlayerSnap(1)];

const samplers: InputSampler[] = [];
const runtimes: MatchRuntime[] = [];

/** A runtime built from `keyframe`, as on every match:start (a new match or a rejoin). */
function join(keyframe: Snapshot) {
  let now = 10_000;
  const sampler = new InputSampler({ target: window, doc: document, bindings: DEFAULT_BINDINGS });
  const rt = new MatchRuntime({
    start: makeMatchStart({ startsAtTick: STARTS_AT, keyframe }),
    myUserId: TEST_USER_IDS[0],
    sampler,
    send: () => undefined,
    isConnected: () => true,
    requestResync: () => undefined,
    nowMs: () => now,
  });
  samplers.push(sampler);
  runtimes.push(rt);
  let tick = Math.max(STARTS_AT, keyframe.tick);
  const frame = () => {
    now += 16;
    rt.frame(now);
  };
  frame();
  return {
    rt,
    /** A snapshot with this much time left, then a frame. */
    left(timeLeft: number) {
      rt.onSnapshot(makeDelta((tick += 3), { players: players(), timeLeft }));
      frame();
    },
    resync(timeLeft: number) {
      rt.onSnapshot(makeKeyframe((tick += 3), { players: players(), timeLeft }));
      frame();
    },
    frame,
  };
}

const running = (timeLeft: number) => makeKeyframe(4000, { players: players(), timeLeft });
const cues = () => vi.mocked(audioEngine.play).mock.calls.filter(([name]) => name === "hurry");

beforeEach(() => {
  useMatchHud.getState().reset();
  vi.spyOn(audioEngine, "playEvent").mockImplementation(() => undefined);
  vi.spyOn(audioEngine, "play").mockReturnValue(true);
  vi.spyOn(audioEngine, "startMusic").mockImplementation(() => undefined);
  vi.spyOn(audioEngine, "stopMusic").mockImplementation(() => undefined);
  vi.spyOn(audioEngine, "setMusicTempo").mockImplementation(() => undefined);
});

afterEach(() => {
  for (const s of samplers.splice(0)) s.detach();
  for (const r of runtimes.splice(0)) r.dispose();
});

describe("the hurry cue in a match", () => {
  it("plays once when the match crosses 30 s, also after a resync", () => {
    const s = join(makeKeyframe(0, { players: players(), timeLeft: 180 }));
    s.left(31);
    expect(cues()).toHaveLength(0);
    s.left(30);
    s.resync(29);
    s.left(20);
    expect(cues()).toHaveLength(1);
  });

  it("plays when the snapshots jump from 40 s to 20 s", () => {
    const s = join(running(40));
    s.left(20);
    expect(cues()).toHaveLength(1);
  });

  it("is silent for somebody who joins late, who starts in the final tempo", () => {
    const s = join(running(25));
    s.left(24);
    expect(cues()).toHaveLength(0);
    expect(audioEngine.setMusicTempo).toHaveBeenLastCalledWith("final");
  });

  it("does not play again when a player who heard it rejoins", () => {
    const first = join(running(31));
    first.left(29);
    first.rt.onConnectionChange(false);
    first.frame();
    first.rt.dispose();
    join(running(22)).left(21);
    expect(cues()).toHaveLength(1);
  });

  it("is silent for a player whose link drops before the mark and returns after it", () => {
    const first = join(running(40));
    first.rt.onConnectionChange(false);
    first.frame();
    first.rt.dispose();
    join(running(20)).left(19);
    expect(cues()).toHaveLength(0);
  });

  it("plays for a player who rejoins with more than 30 s left", () => {
    join(running(45)).left(30);
    expect(cues()).toHaveLength(1);
  });

  it("is silent in a match of less than 30 s", () => {
    const s = join(makeKeyframe(0, { players: players(), timeLeft: 25 }));
    s.left(25);
    s.left(10);
    expect(cues()).toHaveLength(0);
  });
});
