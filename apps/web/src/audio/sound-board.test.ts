import { afterEach, describe, expect, it, vi } from "vitest";
import type { AudioEngine, LoopName } from "./types";
import { buildSoundBoardModel, mountSoundBoard } from "./sound-board";
import { SOUND_LEVELS } from "./synth/levels";

const LOOPS: LoopName[] = ["boil", "fry", "steam", "grill", "fire", "extinguisher", "wind"];

function spyEngine() {
  const loops = new Set<string>();
  const engine = {
    state: "locked",
    unlock: vi.fn(() => Promise.resolve()),
    play: vi.fn(() => true),
    startLoop: vi.fn((_n: LoopName, key: string) => void loops.add(key)),
    stopLoop: vi.fn((key: string) => void loops.delete(key)),
    stopAllLoops: vi.fn(() => loops.clear()),
    activeLoopKeys: vi.fn(() => [...loops]),
    setVolumes: vi.fn(),
    getVolumes: vi.fn(() => ({ master: 0.8, music: 0.6, sfx: 0.9 })),
    startMusic: vi.fn(),
    stopMusic: vi.fn(),
    setMusicTempo: vi.fn(),
    isMusicPlaying: vi.fn(() => false),
    playEvent: vi.fn(),
  };
  return engine;
}
const asEngine = (e: ReturnType<typeof spyEngine>): AudioEngine => e as unknown as AudioEngine;

afterEach(() => {
  vi.useRealTimers();
});

describe("buildSoundBoardModel", () => {
  it("has one entry per one-shot, one toggle per loop, and the music controls", () => {
    const model = buildSoundBoardModel(asEngine(spyEngine()));
    const oneShots = model.filter((m) => m.kind === "oneShot").map((m) => m.label);
    expect([...oneShots].sort()).toEqual(Object.keys(SOUND_LEVELS).sort());
    expect(model.filter((m) => m.kind === "loop").map((m) => m.label)).toEqual(LOOPS);
    const labels = model.map((m) => m.label);
    expect(labels).toEqual(
      expect.arrayContaining([
        "Start music",
        "Stop music",
        "Normal tempo",
        "Final tempo (last 30 s)",
      ]),
    );
  });

  it("calls the matching engine method from each action", () => {
    const engine = spyEngine();
    const model = buildSoundBoardModel(asEngine(engine));
    const by = (label: string) => {
      const entry = model.find((m) => m.label === label);
      if (entry === undefined) throw new Error(label);
      return entry;
    };
    by("chop").action();
    expect(engine.play).toHaveBeenCalledWith("chop");
    by("fry").action();
    expect(engine.startLoop).toHaveBeenCalledWith("fry", "board:fry");
    by("Start music").action();
    expect(engine.startMusic).toHaveBeenCalled();
    by("Stop music").action();
    expect(engine.stopMusic).toHaveBeenCalled();
    by("Normal tempo").action();
    expect(engine.setMusicTempo).toHaveBeenCalledWith("normal");
    by("Final tempo (last 30 s)").action();
    expect(engine.setMusicTempo).toHaveBeenCalledWith("final");
    by("Start three boils").action();
    expect(engine.startLoop).toHaveBeenCalledWith("boil", "board:boil:3");
  });

  it("stops the loop with the same key on the second toggle", () => {
    const engine = spyEngine();
    const entry = buildSoundBoardModel(asEngine(engine)).find((m) => m.label === "grill");
    entry?.action();
    expect(entry?.isOn?.()).toBe(true);
    entry?.action();
    expect(engine.stopLoop).toHaveBeenCalledWith("board:grill");
    expect(entry?.isOn?.()).toBe(false);
  });

  it("spams a one-shot ten times, 50 ms apart", () => {
    vi.useFakeTimers();
    const engine = spyEngine();
    const spam = buildSoundBoardModel(asEngine(engine)).find(
      (m) => m.label === "Spam footstep x10 (50 ms apart)",
    );
    spam?.action();
    expect(engine.play).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(450);
    expect(engine.play).toHaveBeenCalledTimes(10);
  });
});

describe("mountSoundBoard", () => {
  it("builds the controls inside root and the cleanup removes them and stops everything", () => {
    vi.useFakeTimers();
    const outside = document.createElement("p");
    document.body.append(outside);
    const root = document.createElement("div");
    document.body.append(root);
    const engine = spyEngine();
    const cleanup = mountSoundBoard(root, asEngine(engine));
    const buttons = [...root.querySelectorAll("button")];
    expect(buttons.some((b) => b.textContent === "Start audio")).toBe(true);
    for (const name of Object.keys(SOUND_LEVELS)) {
      expect(buttons.some((b) => b.textContent === name)).toBe(true);
    }
    buttons.find((b) => b.textContent === "Start audio")?.click();
    expect(engine.unlock).toHaveBeenCalled();
    expect(root.querySelectorAll("input[type=range]")).toHaveLength(3);
    expect(outside.childNodes).toHaveLength(0);

    vi.advanceTimersByTime(500);
    expect(engine.activeLoopKeys).toHaveBeenCalled();
    cleanup();
    expect(engine.stopAllLoops).toHaveBeenCalled();
    expect(engine.stopMusic).toHaveBeenCalled();
    expect(root.childNodes).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
    outside.remove();
    root.remove();
  });
});
