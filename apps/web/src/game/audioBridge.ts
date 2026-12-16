// The app's one AudioEngine and the calls the game makes on it (track-audio.md "How the web track
// should call it"). The only game file that imports ../audio's engine. Nothing here creates an
// AudioContext: the engine builds it at unlock(), on the first user gesture.
import {
  attachVisibilityHandling,
  createAudioEngine,
  type AudioEngine,
  type LoopName,
  type OneShotName,
  type PlayOptions,
} from "../audio";
import type { GameEvent, SettingsDto } from "../net/protocol";

export type { LoopName, OneShotName, PlayOptions } from "../audio";

/** How long the match music fades out at the end of a match, before the results fanfare. */
export const MUSIC_END_FADE_MS = 300;

export const audioEngine: AudioEngine = createAudioEngine();

export function playEvents(events: readonly GameEvent[], mySlot: number): void {
  for (const e of events) audioEngine.playEvent(e, { localSlot: mySlot });
}

export function applyVolumes(v: SettingsDto["audio"]): void {
  audioEngine.setVolumes({ master: v.master, music: v.music, sfx: v.sfx });
}

/**
 * At "GO" (or at once on a late join): the tempo first, then the music. `"final"` for a late join
 * with 30 s or less left. A no-op for music already playing (a rejoin mid-match).
 */
export function startMatchMusic(tempo: "normal" | "final" = "normal"): void {
  audioEngine.setMusicTempo(tempo);
  audioEngine.startMusic();
}

/** The 30-seconds-left warning. */
export function setFinalTempo(): void {
  audioEngine.setMusicTempo("final");
}

export function stopMatchMusic(): void {
  audioEngine.stopMusic({ fadeMs: MUSIC_END_FADE_MS });
}

/** Starts the loop `name` under `key`, or stops the loop under `key` when `name` is null. */
export function setLoop(key: string, name: LoopName | null): void {
  if (name === null) audioEngine.stopLoop(key);
  else audioEngine.startLoop(name, key);
}

export function playSound(name: OneShotName, options?: PlayOptions): void {
  if (options === undefined) audioEngine.play(name);
  else audioEngine.play(name, options);
}

export function uiClickSound(): void {
  audioEngine.play("uiClick");
}

type GestureTarget = Pick<Window, "addEventListener" | "removeEventListener">;

/** Listeners waiting for the first gesture; a second call while they wait adds none. */
let armed = false;

/**
 * Unlocks the engine on the first `pointerdown` or `keydown` (browsers allow audio only after a
 * gesture), then removes both listeners. Also attaches the page-visibility handling once
 * (suspend while hidden, resume when visible again).
 */
export function unlockAudioOnFirstGesture(target: GestureTarget): void {
  attachVisibilityHandling(document, audioEngine);
  if (armed) return;
  armed = true;
  const onGesture = (): void => {
    target.removeEventListener("pointerdown", onGesture);
    target.removeEventListener("keydown", onGesture);
    armed = false;
    audioEngine.unlock().catch(() => {
      // Refused (or no Web Audio): stay silent and try again on the next gesture.
      unlockAudioOnFirstGesture(target);
    });
  };
  target.addEventListener("pointerdown", onGesture);
  target.addEventListener("keydown", onGesture);
}
