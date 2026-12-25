/**
 * The music's clock, with no Web Audio: which song events fall in a window of audio time, and when.
 *
 * Position is a cursor (pass, index) into one sorted list of every event of a pass (the song plus the
 * final-mode shaker and kicks); it only moves forward, so no event of a pass is ever scheduled twice. Times come
 * from a tempo map anchored at an (audio time, beat) point and recomputed from the event's absolute beat
 * each time (pass x 32 + beat), never by adding step lengths, so nothing drifts. A tempo change re-anchors
 * the map at the moment of the change (the beat reached by then) and glides the tempo linearly over 2 s,
 * so the music keeps its place and never jumps back to bar 1.
 */
import {
  FINAL_BPM,
  FINAL_KICKS,
  FINAL_SHAKER,
  LOOP_BEATS,
  NORMAL_BPM,
  SONG,
  type SongEvent,
} from "./song";

export type TempoMode = "normal" | "final";

/** How long a tempo change takes. */
export const GLIDE_S = 2;

const BPM: Record<TempoMode, number> = { normal: NORMAL_BPM, final: FINAL_BPM };

/** One event to play. */
export interface ScheduledEvent {
  /** Passes of the loop completed before this one (0 for the first). */
  pass: number;
  /** Position of the event in the pass's sorted list: (pass, index) names it uniquely. */
  index: number;
  event: SongEvent;
  /** Audio-clock time of the event's start. */
  time: number;
  /** Seconds from `time` to the end of the event's written length, on the tempo map. */
  duration: number;
  /** Final mode was on when it was scheduled (shaker and extra kicks on, pad brighter). */
  final: boolean;
}

export interface MusicScheduler {
  readonly mode: TempoMode;
  /** Restarts from bar 1, which begins at audio time `at`, at the current mode's tempo (no glide). */
  start(at: number): void;
  /**
   * The events not yet returned whose time falls before `until`, in order. Events already in the past
   * (`time < now`: a late tick or a stalled clock) are dropped, not returned: the cursor jumps to the
   * current position on the same grid. Returns [] before `start`.
   */
  advance(now: number, until: number): ScheduledEvent[];
  /** Glides to the mode's tempo over 2 s from `now`. A repeated mode is a no-op. */
  setMode(mode: TempoMode, now: number): void;
  /** The live tempo at audio time `time` (the start tempo before the map's anchor). */
  bpmAt(time: number): number;
}

interface StreamEvent {
  event: SongEvent;
  finalOnly: boolean;
}

/** One pass, sorted by beat (stable: song events before the final layers on the same beat). */
const STREAM: readonly StreamEvent[] = [
  ...SONG.map((event) => ({ event, finalOnly: false })),
  ...[...FINAL_SHAKER, ...FINAL_KICKS].map((event) => ({ event, finalOnly: true })),
].sort((a, b) => a.event.beat - b.event.beat);

/**
 * The tempo map from an anchor: at `time` the music is at `beat` and plays at `from` BPM, gliding
 * linearly to `to` over `glide` seconds (0: constant). Before the anchor it extends at `from`.
 */
interface TempoMap {
  beat: number;
  time: number;
  from: number;
  to: number;
  glide: number;
}

function bpmOn(m: TempoMap, t: number): number {
  if (m.glide === 0 || t >= m.time + m.glide) return m.to;
  if (t <= m.time) return m.from;
  return m.from + ((m.to - m.from) * (t - m.time)) / m.glide;
}

/** The beat reached at time `t`: the area under bpm/60 from the anchor. */
function beatOn(m: TempoMap, t: number): number {
  const dt = t - m.time;
  if (dt <= 0) return m.beat + (dt * m.from) / 60;
  if (m.glide === 0) return m.beat + (dt * m.to) / 60;
  const g = Math.min(dt, m.glide);
  const gliding = m.from * g + ((m.to - m.from) * g * g) / (2 * m.glide);
  return m.beat + (gliding + Math.max(0, dt - m.glide) * m.to) / 60;
}

/** The time of absolute beat `b`: the inverse of `beatOn`. */
function timeOn(m: TempoMap, b: number): number {
  const db = b - m.beat;
  if (db <= 0) return m.time + (db * 60) / m.from;
  if (m.glide === 0) return m.time + (db * 60) / m.to;
  const glideBeats = ((m.from + m.to) * m.glide) / 120;
  if (db >= glideBeats) return m.time + m.glide + ((db - glideBeats) * 60) / m.to;
  // from·τ + k·τ² = 60·db with k = (to - from) / (2·glide); the root written so k = 0 is safe.
  const k = (m.to - m.from) / (2 * m.glide);
  return m.time + (120 * db) / (m.from + Math.sqrt(m.from * m.from + 240 * k * db));
}

export function createMusicScheduler(initialMode: TempoMode = "normal"): MusicScheduler {
  let mode = initialMode;
  let map: TempoMap | null = null;
  let pass = 0;
  let index = 0;

  const beatOfCursor = () => pass * LOOP_BEATS + (STREAM[index] as StreamEvent).event.beat;

  function step(): void {
    index++;
    if (index === STREAM.length) {
      index = 0;
      pass++;
    }
  }

  /** Moves the cursor to the first event at or after beat `b` (only ever forward). */
  function jumpTo(b: number): void {
    if (beatOfCursor() >= b) return;
    pass = Math.floor(b / LOOP_BEATS);
    const inPass = b - pass * LOOP_BEATS;
    index = STREAM.findIndex((s) => s.event.beat >= inPass);
    if (index < 0) {
      index = 0;
      pass++;
    }
  }

  return {
    get mode() {
      return mode;
    },

    start(at) {
      const bpm = BPM[mode];
      map = { beat: 0, time: at, from: bpm, to: bpm, glide: 0 };
      pass = 0;
      index = 0;
    },

    advance(now, until) {
      const m = map;
      if (!m) return [];
      if (timeOn(m, beatOfCursor()) < now) jumpTo(beatOn(m, now));
      const out: ScheduledEvent[] = [];
      for (;;) {
        const { event, finalOnly } = STREAM[index] as StreamEvent;
        const beat = pass * LOOP_BEATS + event.beat;
        const time = timeOn(m, beat);
        if (time >= until) break;
        if (time >= now && (!finalOnly || mode === "final")) {
          const duration = timeOn(m, beat + event.length) - time;
          out.push({ pass, index, event, time, duration, final: mode === "final" });
        }
        step();
      }
      return out;
    },

    setMode(next, now) {
      if (next === mode) return;
      mode = next;
      if (!map) return;
      const t = Math.max(now, map.time);
      const from = bpmOn(map, t);
      const to = BPM[next];
      map = { beat: beatOn(map, t), time: t, from, to, glide: from === to ? 0 : GLIDE_S };
    },

    bpmAt(time) {
      return map ? bpmOn(map, time) : BPM[mode];
    },
  };
}
