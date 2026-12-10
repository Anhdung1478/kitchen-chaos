/**
 * The music sequencer: a look-ahead scheduler that plays the song through the music bus.
 *
 * Every 25 ms (the injected timer) it asks the scheduler for the events whose start falls within the
 * next 150 ms of the audio clock and builds each as a child voice of one music voice, at its exact
 * audio-clock time. A tick that arrives late skips what is already past; a suspended context (clock
 * stopped) gets nothing new. Each start() makes a fresh voice behind its own fader gain (fade-in 400 ms);
 * stop() ramps that fader linearly to 0, stops the voice's sources just after, and the voice then
 * releases every node it made, the fader included.
 */
import type { AudioEngineOptions, NoiseBuffers } from "../types";
import { MIN_ATTACK_S, type VoiceControl, type VoiceSetup } from "../voice";
import { HUMANISE_S, playPart, VELOCITY_SPREAD } from "./instruments";
import { createMusicScheduler, type ScheduledEvent, type TempoMode } from "./scheduler";
import { passMidi } from "./song";

export interface Sequencer {
  /** Starts from bar 1, fading in over 400 ms. A no-op while playing (or once disposed). */
  start(): void;
  /** Fades out over `fadeMs` (at least 15 ms) and stops scheduling. A no-op while stopped. */
  stop(fadeMs: number): void;
  /** Glides to 108 ("normal") or 132 ("final") BPM over 2 s; remembered while stopped. */
  setTempo(mode: TempoMode): void;
  isPlaying(): boolean;
  /** The live tempo (mid-glide values included). */
  currentBpm(): number;
  /** Stops everything at once and disconnects every node; later calls are no-ops. */
  dispose(): void;
}

export interface SequencerDeps {
  ctx: AudioContext;
  /** Where the music goes: the engine's music bus. */
  out: AudioNode;
  noise: NoiseBuffers;
  timer: NonNullable<AudioEngineOptions["timer"]>;
  random: () => number;
  /** Makes the music voice (the engine passes `createVoice` from voice.ts). */
  createVoice: (setup: VoiceSetup) => VoiceControl;
}

/** The scheduler's tick and how far ahead it schedules. */
export const TICK_MS = 25;
export const LOOKAHEAD_S = 0.15;
const FADE_IN_S = 0.4;
/** stop() never fades faster than this (the engine's shortest release). */
const MIN_FADE_S = 0.015;
/** Sources stop this long after the fader reaches 0. */
const STOP_AFTER_FADE_S = 0.03;

/** One start(): its voice and the fader between the voice and `out`. */
interface Session {
  control: VoiceControl;
  fader: GainNode;
  t0: number;
}

export function createSequencer(deps: SequencerDeps): Sequencer {
  const { ctx, timer, random } = deps;
  const scheduler = createMusicScheduler();
  /** Sessions not yet cleaned up: the playing one and any still fading out. */
  const sessions = new Set<Session>();
  let playing: Session | null = null;
  let timerId: number | null = null;
  let disposed = false;

  function clearTimer(): void {
    if (timerId === null) return;
    timer.clear(timerId);
    timerId = null;
  }

  function play(session: Session, e: ScheduledEvent, now: number): void {
    const melody = e.event.kind === "melody";
    const shift = melody ? HUMANISE_S * (2 * random() - 1) : 0;
    const velocity = melody ? 1 + VELOCITY_SPREAD * (2 * random() - 1) : 1;
    session.control.voice.child(Math.max(now, e.time + shift), (v) =>
      playPart(v, {
        kind: e.event.kind,
        midi: passMidi(e.event, e.pass),
        beat: e.event.beat,
        duration: e.duration,
        final: e.final,
        velocity,
      }),
    );
  }

  function tick(): void {
    const session = playing;
    if (!session) return;
    const now = ctx.currentTime;
    for (const e of scheduler.advance(now, now + LOOKAHEAD_S)) play(session, e, now);
  }

  function newSession(): Session {
    const t0 = ctx.currentTime;
    const fader = ctx.createGain();
    fader.connect(deps.out);
    fader.gain.setValueAtTime(0, t0);
    fader.gain.linearRampToValueAtTime(1, t0 + FADE_IN_S);
    const session: Session = {
      fader,
      t0,
      control: deps.createVoice({
        ctx,
        destination: fader,
        pan: 0,
        noise: deps.noise,
        random,
        // The fader does the fade-in; the voice's gate only needs its anti-click minimum.
        fadeIn: { floor: 0, seconds: MIN_ATTACK_S },
        onCleanup: () => {
          fader.disconnect();
          sessions.delete(session);
        },
      }),
    };
    sessions.add(session);
    return session;
  }

  /** Ramps the fader linearly from where it is now to 0 at `now + fade`. */
  function fadeOutFader(session: Session, now: number, fade: number): void {
    const gain = session.fader.gain;
    if (typeof gain.cancelAndHoldAtTime === "function") {
      gain.cancelAndHoldAtTime(now);
    } else {
      // No cancelAndHold (Firefox): the fade-in is linear, so its value now is known.
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(Math.min(1, (now - session.t0) / FADE_IN_S), now);
    }
    gain.linearRampToValueAtTime(0, now + fade);
  }

  return {
    start() {
      if (disposed || playing) return;
      playing = newSession();
      scheduler.start(playing.t0);
      tick();
      timerId = timer.set(tick, TICK_MS);
    },

    stop(fadeMs) {
      const session = playing;
      if (!session) return;
      playing = null;
      clearTimer();
      const now = ctx.currentTime;
      const fade = Math.max(MIN_FADE_S, Number.isFinite(fadeMs) ? fadeMs / 1000 : 0);
      fadeOutFader(session, now, fade);
      // Stops every source (scheduled ones too) once the fader is at 0; the voice then cleans up.
      session.control.fadeOut(fade, fade + STOP_AFTER_FADE_S);
    },

    setTempo(mode) {
      if (disposed) return;
      scheduler.setMode(mode, ctx.currentTime);
    },

    isPlaying() {
      return playing !== null;
    },

    currentBpm() {
      return scheduler.bpmAt(ctx.currentTime);
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      playing = null;
      clearTimer();
      for (const session of [...sessions]) session.control.kill();
    },
  };
}
