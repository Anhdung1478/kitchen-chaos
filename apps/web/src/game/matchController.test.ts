import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MatchSink } from "../net/connection";
import type { InputMsg, MatchResult } from "../net/protocol";
import { useMatchHud } from "../state/matchHud";
import { audioEngine } from "./audioBridge";
import { DEFAULT_BINDINGS } from "./bindings";
import { EntityView } from "./entityView";
import { InputSampler } from "./inputSampler";
import { createMatchController, inputSampler, useRuntimeHolder } from "./matchController";
import { TEST_MATCH_ID, TEST_USER_IDS, makeMatchStart } from "./testing/snapshots";

const OTHER_MATCH_ID = "00000000-0000-4000-8000-0000000000cc";

const RESULT: MatchResult = {
  matchId: TEST_MATCH_ID,
  levelId: "starter-kitchen",
  playerCount: 2,
  score: 80,
  stars: 1,
  starThresholds: [40, 100, 160],
  ordersCompleted: 2,
  ordersFailed: 1,
  tipsTotal: 4,
  bestCombo: 1,
  players: [],
};

let sampler: InputSampler;
let sent: InputMsg[];
let resync: ReturnType<typeof vi.fn<() => void>>;
let sink: MatchSink;

beforeEach(() => {
  useMatchHud.getState().reset();
  useRuntimeHolder.setState({ runtime: null, generation: 0 });
  vi.spyOn(audioEngine, "stopAllLoops").mockImplementation(() => undefined);
  vi.spyOn(audioEngine, "stopMusic").mockImplementation(() => undefined);
  vi.spyOn(audioEngine, "playEvent").mockImplementation(() => undefined);
  sampler = new InputSampler({ target: window, doc: document, bindings: DEFAULT_BINDINGS });
  sent = [];
  resync = vi.fn<() => void>();
  sink = createMatchController({
    sampler,
    send: (m) => sent.push(m),
    isConnected: () => true,
    resync,
    myUserId: () => TEST_USER_IDS[0],
  });
});

afterEach(() => {
  sink.onRoomLeft();
});

describe("createMatchController", () => {
  it("keeps the sampler suspended until a match starts", () => {
    expect(sampler.isSuspended()).toBe(true);
    sink.onMatchStart(makeMatchStart());
    expect(sampler.isSuspended()).toBe(false);
  });

  it("builds a runtime on match:start and a new one, disposing the old, on the next", () => {
    sink.onMatchStart(makeMatchStart());
    const first = useRuntimeHolder.getState().runtime;
    expect(first).not.toBeNull();
    expect(useRuntimeHolder.getState().generation).toBe(1);
    const dispose = vi.spyOn(first!, "dispose");

    sink.onMatchStart(makeMatchStart({ seed: 2 }));
    const second = useRuntimeHolder.getState().runtime;
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(second).not.toBe(first);
    expect(useRuntimeHolder.getState().generation).toBe(2);
  });

  it("resets the HUD on match:start, and a new match starts with the overlay closed", () => {
    useMatchHud
      .getState()
      .set({ score: 300, result: RESULT, overlayOpen: true, captureActive: true });
    sink.onMatchStart(makeMatchStart());
    const hud = useMatchHud.getState();
    expect(hud.score).toBe(0);
    expect(hud.result).toBeNull();
    expect(hud.overlayOpen).toBe(false);
    expect(hud.captureActive).toBe(false);
    expect(hud.phase).toBe("countdown");
    expect(sampler.isSuspended()).toBe(false);
  });

  it("keeps the overlay open on a rejoin into the same match that is still running", () => {
    sink.onMatchStart(makeMatchStart());
    useMatchHud.getState().set({ overlayOpen: true });
    sink.onMatchStart(makeMatchStart());
    expect(useMatchHud.getState().overlayOpen).toBe(true);
    expect(sampler.isSuspended()).toBe(true);
  });

  it("closes the overlay for another match id, after the match ended and when the room is left", () => {
    sink.onMatchStart(makeMatchStart());
    useMatchHud.getState().set({ overlayOpen: true, captureActive: true });
    sink.onMatchStart({ ...makeMatchStart(), matchId: OTHER_MATCH_ID });
    expect(useMatchHud.getState().overlayOpen).toBe(false);

    useMatchHud.getState().set({ overlayOpen: true, captureActive: true });
    sink.onMatchEnd({ ...RESULT, matchId: OTHER_MATCH_ID });
    expect(useMatchHud.getState().overlayOpen).toBe(false);
    expect(useMatchHud.getState().captureActive).toBe(false);
    // The same match id again after it ended is a new run, not a rejoin.
    useMatchHud.getState().set({ overlayOpen: true });
    sink.onMatchStart({ ...makeMatchStart(), matchId: OTHER_MATCH_ID });
    expect(useMatchHud.getState().overlayOpen).toBe(false);

    useMatchHud.getState().set({ overlayOpen: true });
    sink.onRoomLeft();
    expect(useMatchHud.getState().overlayOpen).toBe(false);
  });

  it("disposes the runtime and suspends the sampler when the room is left", () => {
    sink.onMatchStart(makeMatchStart());
    const rt = useRuntimeHolder.getState().runtime!;
    const dispose = vi.spyOn(rt, "dispose");
    sink.onRoomLeft();
    expect(useRuntimeHolder.getState().runtime).toBeNull();
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(sampler.isSuspended()).toBe(true);
    expect(audioEngine.stopAllLoops).toHaveBeenCalled();
    expect(audioEngine.stopMusic).toHaveBeenCalled();
    expect(useMatchHud.getState().phase).toBe("none");
  });

  it("stores the result even without a runtime (a reload during results)", () => {
    sink.onMatchEnd(RESULT);
    expect(useMatchHud.getState().result).toEqual(RESULT);
    sink.onMatchSaved({
      matchId: TEST_MATCH_ID,
      personalBests: { [TEST_USER_IDS[0]]: true },
      openedStages: [],
    });
    expect(useMatchHud.getState().saved?.personalBests[TEST_USER_IDS[0]]).toBe(true);
  });

  it("ends the runtime's match and suspends the sampler on match:end", () => {
    sink.onMatchStart(makeMatchStart());
    sink.onMatchEnd(RESULT);
    expect(useRuntimeHolder.getState().runtime?.phase).toBe("ended");
    expect(useMatchHud.getState().result).toEqual(RESULT);
    expect(sampler.isSuspended()).toBe(true);
  });

  it("forwards snapshots, events and connection changes to the runtime", () => {
    sink.onMatchStart(makeMatchStart());
    const rt = useRuntimeHolder.getState().runtime!;
    const onSnapshot = vi.spyOn(rt, "onSnapshot");
    const onEvents = vi.spyOn(rt, "onEvents");
    const onConnectionChange = vi.spyOn(rt, "onConnectionChange");
    const snap = makeMatchStart().keyframe;
    sink.onSnapshot(snap);
    sink.onEvents([{ e: "countdown", n: 3 }]);
    sink.onConnectionChange(false);
    expect(onSnapshot).toHaveBeenCalledWith(snap);
    expect(onEvents).toHaveBeenCalledWith([{ e: "countdown", n: 3 }]);
    expect(onConnectionChange).toHaveBeenCalledWith(false);
  });

  it("mirrors the overlay and key capture into the sampler", () => {
    sink.onMatchStart(makeMatchStart());
    expect(sampler.isSuspended()).toBe(false);
    useMatchHud.getState().set({ overlayOpen: true });
    expect(sampler.isSuspended()).toBe(true);
    useMatchHud.getState().set({ captureActive: true });
    useMatchHud.getState().set({ overlayOpen: false });
    expect(sampler.isSuspended()).toBe(true);
    useMatchHud.getState().set({ captureActive: false });
    expect(sampler.isSuspended()).toBe(false);
  });

  it("asks for a resync through its dependency", () => {
    sink.onMatchStart(makeMatchStart());
    sink.onSnapshot({ ...makeMatchStart().keyframe, tick: -1 });
    expect(resync).toHaveBeenCalledTimes(1);
  });
});

describe("createMatchController: a match that cannot be built", () => {
  function failingStarts(): [string, () => ReturnType<typeof makeMatchStart>][] {
    return [
      ["an unknown level", () => ({ ...makeMatchStart(), levelId: "no-such-level" })],
      [
        "a constructor error",
        () => {
          vi.spyOn(EntityView.prototype, "apply").mockImplementation(() => {
            throw new Error("boom");
          });
          return makeMatchStart({ seed: 3 });
        },
      ],
    ];
  }

  for (const [label, make] of failingStarts()) {
    it(`handles ${label}: old runtime gone, music stopped, sampler suspended, error reported`, () => {
      const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
      sink.onMatchStart(makeMatchStart());
      const old = useRuntimeHolder.getState().runtime!;
      const dispose = vi.spyOn(old, "dispose");
      vi.mocked(audioEngine.stopMusic).mockClear();

      sink.onMatchStart(make());

      expect(dispose).toHaveBeenCalledTimes(1);
      expect(audioEngine.stopMusic).toHaveBeenCalledTimes(1);
      expect(useRuntimeHolder.getState().runtime).toBeNull();
      expect(useRuntimeHolder.getState().generation).toBe(2);
      expect(sampler.isSuspended()).toBe(true);
      expect(error).toHaveBeenCalledTimes(1);
      // Later traffic goes nowhere and throws nothing.
      expect(() => sink.onSnapshot(makeMatchStart().keyframe)).not.toThrow();
    });
  }
});

describe("inputSampler", () => {
  it("is the app-wide sampler and starts suspended", () => {
    expect(inputSampler).toBeInstanceOf(InputSampler);
    expect(inputSampler.isSuspended()).toBe(true);
  });
});
