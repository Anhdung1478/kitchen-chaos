import { describe, expect, it, vi } from "vitest";
import {
  applyVolumes,
  audioEngine,
  playEvents,
  playSound,
  setFinalTempo,
  setLoop,
  startMatchMusic,
  stopMatchMusic,
  uiClickSound,
  unlockAudioOnFirstGesture,
} from "./audioBridge";

describe("audioBridge", () => {
  it("plays every event with my slot as the local slot", () => {
    const playEvent = vi.spyOn(audioEngine, "playEvent").mockImplementation(() => undefined);
    playEvents(
      [
        { e: "countdown", n: 0 },
        { e: "pickup", slot: 1, itemId: 4 },
      ],
      0,
    );
    expect(playEvent).toHaveBeenCalledTimes(2);
    expect(playEvent).toHaveBeenNthCalledWith(1, { e: "countdown", n: 0 }, { localSlot: 0 });
    expect(playEvent).toHaveBeenNthCalledWith(
      2,
      { e: "pickup", slot: 1, itemId: 4 },
      { localSlot: 0 },
    );
  });

  it("sets the volumes", () => {
    const setVolumes = vi.spyOn(audioEngine, "setVolumes").mockImplementation(() => undefined);
    applyVolumes({ master: 0.5, music: 0.4, sfx: 0.3 });
    expect(setVolumes).toHaveBeenCalledWith({ master: 0.5, music: 0.4, sfx: 0.3 });
  });

  it("starts the match music at the normal tempo, or the final one for a late join", () => {
    const tempo = vi.spyOn(audioEngine, "setMusicTempo").mockImplementation(() => undefined);
    const start = vi.spyOn(audioEngine, "startMusic").mockImplementation(() => undefined);
    startMatchMusic();
    expect(tempo).toHaveBeenLastCalledWith("normal");
    expect(start).toHaveBeenCalledTimes(1);
    expect(tempo.mock.invocationCallOrder[0]).toBeLessThan(start.mock.invocationCallOrder[0]!);
    startMatchMusic("final");
    expect(tempo).toHaveBeenLastCalledWith("final");
    expect(start).toHaveBeenCalledTimes(2);
  });

  it("switches to the final tempo and stops the music with a short fade", () => {
    const tempo = vi.spyOn(audioEngine, "setMusicTempo").mockImplementation(() => undefined);
    const stop = vi.spyOn(audioEngine, "stopMusic").mockImplementation(() => undefined);
    setFinalTempo();
    expect(tempo).toHaveBeenCalledWith("final");
    stopMatchMusic();
    expect(stop).toHaveBeenCalledWith({ fadeMs: 300 });
  });

  it("starts a loop by key and stops it with null", () => {
    const startLoop = vi.spyOn(audioEngine, "startLoop").mockImplementation(() => undefined);
    const stopLoop = vi.spyOn(audioEngine, "stopLoop").mockImplementation(() => undefined);
    setLoop("spray:1", "extinguisher");
    expect(startLoop).toHaveBeenCalledWith("extinguisher", "spray:1");
    setLoop("spray:1", null);
    expect(stopLoop).toHaveBeenCalledWith("spray:1");
  });

  it("plays one-shots and the UI click", () => {
    const play = vi.spyOn(audioEngine, "play").mockReturnValue(true);
    playSound("footstep", { gain: 0.4 });
    expect(play).toHaveBeenCalledWith("footstep", { gain: 0.4 });
    uiClickSound();
    expect(play).toHaveBeenLastCalledWith("uiClick");
  });

  it("unlocks on the first keydown only, removes its listeners and attaches visibility once", () => {
    const unlock = vi.spyOn(audioEngine, "unlock").mockResolvedValue(undefined);
    const suspend = vi.spyOn(audioEngine, "suspend").mockResolvedValue(undefined);
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");

    unlockAudioOnFirstGesture(window);
    unlockAudioOnFirstGesture(window); // already armed: no second set of listeners
    expect(add.mock.calls.filter(([t]) => t === "keydown")).toHaveLength(1);
    expect(add.mock.calls.filter(([t]) => t === "pointerdown")).toHaveLength(1);

    window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyW" }));
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyW" }));
    window.dispatchEvent(new Event("pointerdown"));
    expect(unlock).toHaveBeenCalledTimes(1);
    expect(remove.mock.calls.map(([t]) => t).sort()).toEqual(["keydown", "pointerdown"]);

    // Visibility handling is attached: hiding the page suspends a running engine.
    vi.spyOn(audioEngine, "state", "get").mockReturnValue("running");
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(suspend).toHaveBeenCalledTimes(1);
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
  });

  it("listens again when the unlock is refused, and unlocks on the next gesture", async () => {
    const unlock = vi
      .spyOn(audioEngine, "unlock")
      .mockRejectedValueOnce(new Error("refused"))
      .mockResolvedValue(undefined);
    unlockAudioOnFirstGesture(window);
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyW" }));
    expect(unlock).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => {
      window.dispatchEvent(new Event("pointerdown"));
      expect(unlock).toHaveBeenCalledTimes(2);
    });
    window.dispatchEvent(new Event("pointerdown"));
    await Promise.resolve();
    expect(unlock).toHaveBeenCalledTimes(2);
  });
});
