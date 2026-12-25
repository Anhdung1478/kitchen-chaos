# Audio Plan

**Goal:** A dependency-free Web Audio engine that synthesises every Kitchen Chaos sound effect and a looping, tempo-shifting music track at runtime, behind a small typed API.
**Owns:** `apps/web/src/audio/**`
**Spec:** `game-design.md` §12 (Audio), with §3, §4 and §7 for when sounds happen; `network-protocol.md` §4 (`GameEvent`); `implementation-plan.md` task 6.5; `database-schema.md` line 79 (saved volumes, defaults `master 0.8, music 0.6, sfx 0.9`).

## Public API

This is the contract the web track codes against. It lives in `apps/web/src/audio/index.ts` (re-exporting from `types.ts` and `engine.ts`). Nothing in `apps/web/src/audio/` imports React, and nothing touches `window` or `document` except through an argument (see `attachVisibilityHandling`).

```ts
import type { GameEvent } from "@kc/shared";   // see "Assumptions to reconcile"

/** Every one-shot sound. Each has a recipe in "Sound design". */
export type OneShotName =
  | "footstep" | "dash"
  | "chop" | "chopDone" | "cookDone" | "washDone"
  | "pickup" | "place" | "throw" | "catch" | "trash"
  | "orderNew" | "serve" | "success" | "expired" | "reject"
  | "burnWarning" | "burnt" | "fireStart" | "fireOut"
  | "countdownTick" | "countdownGo" | "hurry"
  | "fanfare1" | "fanfare2" | "fanfare3"
  | "uiClick" | "uiHover"
  | "playerLeft" | "playerBack"
  // Milestone 12
  | "carHorn" | "carPass" | "knockout" | "chefBack" | "walkerStep"
  | "plankCreak" | "plankLock" | "rumble" | "emberLand";

/** Looping sounds tied to something in the world. */
export type LoopName = "boil" | "fry" | "steam" | "grill" | "fire" | "extinguisher" | "wind";
// A loop whose key starts with "floorfire:" has low priority: at most two sound, one is not started when the
// pool is full, and other keys steal them first. The key "wind" is never stolen.

export interface PlayOptions {
  /** Extra gain multiplier, 0–1. Default 1. Use about 0.5 for other chefs' sounds. */
  gain?: number;
  /** Playback-rate style pitch multiplier, 0.5–2. Default 1. Applied on top of the sound's own random variation. */
  pitch?: number;
  /** Stereo position, -1 (left) to 1 (right). Default 0. */
  pan?: number;
}

export interface LoopOptions {
  gain?: number;   // 0–1, default 1
  pan?: number;    // -1…1, default 0
}

export interface Volumes { master: number; music: number; sfx: number }   // each 0–1

export type EngineState = "locked" | "running" | "suspended" | "disposed";

export interface EventContext {
  /** The slot of the player on this computer. Events from other slots play at half gain and a different pan of 0. */
  localSlot: number;
}

/** One sound to play, as produced by mapEvent. */
export interface SoundCue { name: OneShotName; options?: PlayOptions }

export interface AudioEngineOptions {
  /** Builds the context. Defaults to `() => new AudioContext({ latencyHint: "interactive" })`. Tests inject a fake. */
  createContext?: () => AudioContext;
  /** Initial volumes. Default { master: 0.8, music: 0.6, sfx: 0.9 }. */
  volumes?: Volumes;
  /** Monotonic clock in ms for rate limiting. Default `() => performance.now()`. */
  now?: () => number;
  /** Timer used by the music scheduler. Default setInterval/clearInterval. Tests inject a manual one. */
  timer?: { set(fn: () => void, ms: number): number; clear(id: number): void };
  /** Random source in [0,1). Default Math.random. Tests inject a seeded one. */
  random?: () => number;
  maxOneShotVoices?: number;   // default 24
  maxLoopVoices?: number;      // default 10
}

export interface AudioEngine {
  readonly state: EngineState;

  /**
   * Creates the AudioContext (if not yet created), builds the buses, noise buffers and limiter, and resumes the context.
   * Call from a user gesture (pointerdown, keydown). Idempotent: later calls just resume if suspended.
   * Until it has been called, every other method is a harmless no-op (volumes are remembered).
   */
  unlock(): Promise<void>;

  /** Plays a one-shot. Returns true if a voice started, false if skipped (locked, rate-limited, disposed). */
  play(name: OneShotName, options?: PlayOptions): boolean;

  /** Starts a loop identified by `key` (for example "station:12"). A key that is already looping is left alone. */
  startLoop(name: LoopName, key: string, options?: LoopOptions): void;
  /** Fades out (80 ms) and removes the loop with this key. Unknown keys are ignored. */
  stopLoop(key: string): void;
  stopAllLoops(): void;
  /** Keys of the loops that are currently running (for debugging and tests). */
  activeLoopKeys(): string[];

  setVolumes(volumes: Volumes): void;   // values clamped to 0–1
  getVolumes(): Volumes;

  /** Starts the music loop from bar 1. If called before unlock(), music starts as soon as unlock() completes. */
  startMusic(): void;
  /** Fades the music out over `fadeMs` (default 600; a non-finite value such as NaN also means the default, Milestone 6) and stops the scheduler. */
  stopMusic(options?: { fadeMs?: number }): void;
  /** "normal" = 108 BPM, "final" = 150 BPM (last 30 s). The change ramps over 2 s. */
  setMusicTempo(mode: "normal" | "final"): void;
  isMusicPlaying(): boolean;

  /** Maps the event to cues with `mapEvent` and plays them. Convenience for the match:events handler. */
  playEvent(event: GameEvent, context: EventContext): void;

  /** Suspends the context (tab hidden). Loops and music pause with it. */
  suspend(): Promise<void>;
  resume(): Promise<void>;

  /** Stops everything, disconnects every node, closes the context. The engine cannot be reused. */
  dispose(): Promise<void>;
}

export function createAudioEngine(options?: AudioEngineOptions): AudioEngine;

/**
 * Pure mapping from a game event to the sounds it triggers. No engine needed.
 * Total over every `GameEvent["e"]`: returns [] for events that make no sound.
 */
export function mapEvent(event: GameEvent, context: EventContext): SoundCue[];

/**
 * Calls engine.suspend() when the page becomes hidden and engine.resume() when it becomes visible.
 * `target` defaults to the global `document`. Returns a function that removes the listener.
 */
export function attachVisibilityHandling(
  engine: AudioEngine,
  target?: Pick<Document, "addEventListener" | "removeEventListener" | "visibilityState">,
): () => void;

/** Dev-only sound board (`audio/sound-board.ts`). Plain DOM, no React. Builds buttons inside `root`; returns a cleanup function. As built (Milestone 6): NOT re-exported from `audio/index.ts`; the dev screen imports it directly from `audio/sound-board`, so no build carries it. */
export function mountSoundBoard(root: HTMLElement, engine: AudioEngine): () => void;
```

### How the web track should call it (guidance, not part of the contract)

The bridge from game events and snapshots to the engine (everything in this list) is built by the web track, outside `apps/web/src/audio/**`; this track only provides the engine and `mapEvent`.

- On the first `pointerdown` or `keydown`: `void engine.unlock()`. Add the volumes from the account (`audio` JSON) with `setVolumes` at any time.
- `match:events` handler: `for (const e of events) engine.playEvent(e, { localSlot })`.
- Things with no `GameEvent` (the web track derives them from snapshots and input):
  - Footsteps: every 0.28 s while a chef is moving, `play("footstep", { gain: slot === localSlot ? 1 : 0.4 })`.
  - Dash: `play("dash")` when the local `InputMsg.dash` is sent (and for other chefs when their `dashing` state starts).
  - Chop hits: while a chef holds Space at a board with a choppable item, `play("chop")` every 0.33 s.
  - Cooking loops: for each station or cookware with something cooking, `startLoop("boil" | "fry" | "steam" | "grill", "cook:<stationId>")`; `stopLoop` when it stops. Fire: `startLoop("fire", "fire:<stationId>")` on `fireStart`, `stopLoop` on `fireOut`. Extinguisher: `startLoop("extinguisher", "spray:<slot>")` while a chef sprays.
  - Match timer: `setMusicTempo("final")` when 30 s remain; `startMusic()` at the match start (after the countdown's GO); `stopMusic()` at match end, then `play("fanfare1" | "fanfare2" | "fanfare3")` by stars (nothing for 0 stars).
  - Menu screens: `uiClick` and `uiHover` on buttons.
  - Milestone 12: `carHorn`, `carPass`, `walkerStep`, `plankCreak`, `plankLock` and the `wind` loop are played by the web track from what it computes to draw; floor fires use `startLoop("fire", "floorfire:<x>,<y>")` for the two nearest to the own chef. `knockedOut`, `chefBack`, `rumble`, `emberLanded` and `floorFireOut` are mapped by `mapEvent`. The recipes of the new sounds are in `apps/web/src/audio/synth/` (`street.ts`, `sky.ts`, `volcano.ts`).

## Dependencies to install

None. The engine uses only the browser's Web Audio API. Tests use a small hand-written fake `AudioContext` (Task 1), so no mock library is needed. (The fake is needed because jsdom, the environment the web app's tests run in, provides no `AudioContext`, `OfflineAudioContext` or any other Web Audio class.) Nothing to verify with `npm view`.

## Needs from other tracks

| Need | From | Why |
|---|---|---|
| `GameEvent` exported as a type from `@kc/shared` | Built: `packages/shared/src/protocol/match.ts` exports the `GameEvent` union (and `GameEventSchema`) | `mapEvent` and `playEvent` are typed on it. |
| `@kc/shared` as a dependency of `@kc/web`, and the web Vitest setup | Built (foundation): `apps/web/vite.config.ts` runs tests in **jsdom** with `setupFiles: ./src/test/setup.ts` (jest-dom matchers, `cleanup` after each test, a `matchMedia` stub) and `restoreMocks: true` | Audio tests run from the repository root with `pnpm exec vitest run --project @kc/web apps/web/src/audio`, and must pass under that jsdom environment and setup: mocks and spies are restored after every test, so create them inside each test or `beforeEach`. |
| The `/dev/sound` page (dev-only: on the Vite dev server only, `import.meta.env.DEV && import.meta.env.MODE === "development"`, loaded with a dynamic import) that renders an empty `<div>` and calls `mountSoundBoard(div, engine)` in an effect, using the app's one shared engine | Web track (its own files, outside `apps/web/src/audio/**`; this track does not build it) | The sound board lives in `audio/` but needs a page to mount on. |
| The bridge from game events to sound: first-gesture `unlock()`, the `playEvent` call, footstep, dash, chop-hit, loop start/stop and tempo calls listed above, and volume persistence (Settings screen to `setVolumes`) | Web track (its own files, outside `apps/web/src/audio/**`) | The audio track only provides the engine. |
| Nothing from server, content, core or renderer. | | |

### Assumptions to reconcile
- `GameEvent` is imported from `@kc/shared` (`import type { GameEvent } from "@kc/shared";`), where it is exported.
- `countdown` with `n: 0` means "GO" (the protocol type allows `3 | 2 | 1 | 0` and nothing else says what 0 is).
- The final fanfare is triggered by the web track from `MatchResult.stars`; there is no `GameEvent` for match end.
- One `serve` event (`orderServed`) triggers both the ding and the jingle, with the jingle a little louder for a combo of 2 or more.

## Global Constraints

- Change only `apps/web/src/audio/**`. Never edit a `package.json`, the lockfile, `apps/web/vite.config.ts`, `apps/web/src/test/setup.ts` or any root configuration, and never run `pnpm add` or `pnpm install`.
- Tests run in the web app's jsdom environment with its setup file; the command is `pnpm exec vitest run --project @kc/web apps/web/src/audio[/<file>]` from the repository root. Web Audio still comes only from the fake of Task 1 (jsdom has none). Test output must be clean.
- TypeScript `strict` with `noUncheckedIndexedAccess`, no `any`, named exports only. Casting the fake context to `AudioContext` uses `as unknown as AudioContext` in test helpers only.
- No React, no DOM globals and no `window` or `document` access in `apps/web/src/audio/**` except inside `mountSoundBoard` (it receives an `HTMLElement`) and the default arguments of `createAudioEngine` and `attachVisibilityHandling`, evaluated lazily when called.
- No audio files, no `fetch`, no `import` of any asset. Every sound is oscillators, noise buffers and filters.
- Nothing is created before `unlock()`: no `AudioContext`, no node, no buffer, no timer.
- All gain changes go through `setTargetAtTime` or linear/exponential ramps. Every voice starts with an attack of at least 3 ms and ends with a release of at least 15 ms. Never `gain.value = x` on a running node and never an abrupt `stop()` on an audible source.
- Every one-shot cleans up: all its sources are stopped at a scheduled time and its voice gain is disconnected when the last source ends.
- Every one-shot sound is accepted through the shared test helper `expectSoundRules(name, limits)` in `apps/web/src/audio/testing/sound-rules.ts`, where `limits` is `{ maxSeconds }` plus an exact node count (`nodes`) or, where the plan allows it, `maxNodes`. A synth never automates or assigns the voice's output gain: each layer has its own gain node.
- Sounds are friendly and cartoonish: no square waves above 1.2 kHz unmuffled, no noise bursts with a peak above -6 dBFS, nothing with a harsh top end (every voice passes a lowpass at or below 8 kHz except the short "ding" partials, which are sines).
- Output stays below the limiter: bus levels are chosen so the typical busy scene (4 chefs, 3 loops, music) peaks around -6 dBFS before the master compressor.
- Pure helpers (`mapEvent`, the rate limiter, the voice pool, music note data) have no Web Audio dependency and are tested without the fake context.
- Each task ends with one commit of only its own files, commit messages carry no trailer. Never push.

## Sound design

### Conventions used by every recipe

- **Level** is peak gain of the voice before the SFX bus, with the "serve ding" as the 1.00 reference (about -6 dBFS). Other sounds are listed relative to it. Buses then scale by the user's volumes.
- **Envelope** `A/D/S/R` in ms. Unless stated, `exp` means an exponential ramp to 0.0001 (never to 0), `lin` a linear ramp.
- **`j(x, p)`** means the value `x` multiplied by a fresh random factor in `[1-p, 1+p]` taken when the sound starts. Every one-shot applies the caller's `pitch` option on top of its frequencies.
- **Noise** is built once at `unlock()` into three 2-second mono buffers: `white` (uniform -1…1), `pink` (Paul Kellet filter of white), `brown` (leaky integrator of white, 0.02 leak, normalised to peak 0.9). A noise source always starts at a random offset into the buffer (`start(when, random()*1.5)`), so repeats differ.
- **Voice helper:** each synth receives a `Voice` object with `osc(type, freq)`, `noise(kind)`, `filter(type, freq, q)`, `gain()` and `chain(...)` that create nodes, register them for stop and cleanup, and connect the chain to the voice output. Synths never call `start` or `stop` themselves; they call `v.start(node, t)` and `v.stop(node, t)`.
- **Panning:** if `pan !== 0`, the voice output goes through a `StereoPanner`.

### One-shot sounds

| Name | Recipe | Level |
|---|---|---|
| **footstep** | Soft "pat". Layer 1: sine, start `j(150,.12)` Hz sweeping exp to 70 Hz over 70 ms, env 3/60/0/20 (peak 1). Layer 2: brown noise through lowpass `j(900,.2)` Hz Q 0.7, env 2/45/0/15, 0.6 of layer 1. Alternate a `foot` flag each call: odd steps use pitch ×0.93. Total about 90 ms. | 0.30 |
| **dash** | Whoosh. Pink noise through a bandpass, Q 1.2, centre frequency sweeping exp 500 → 2400 Hz over 220 ms, then 2400 → 900 Hz over the last 120 ms; gain env 15 attack to 1, hold to 150 ms, exp release to 340 ms. Add a sine glide 280 → 520 Hz over 200 ms at 0.25 relative for body. Total 340 ms. | 0.45 |
| **chop** | "Thunk" with a woody click. Layer 1: sine `j(210,.08)` Hz → 90 Hz over 80 ms, env 1/90/0/25. Layer 2: triangle `j(520,.1)` Hz fixed, env 1/35/0/10 at 0.4. Layer 3: white noise through highpass 2500 Hz then lowpass 6500 Hz, env 1/18/0/8, 0.35 (the blade tick). Total about 120 ms. Every 3rd call (counter) pitch ×1.12 for the "cut through" feel. | 0.55 |
| **chopDone** | Rising two-note chime: sine at `j(784,.01)` Hz (G5) for 90 ms then sine at 1047 Hz (C6) for 160 ms starting at 70 ms; each 3/—/0/exp, release to silence over its length; plus the `chop` thunk at 0.6. | 0.50 |
| **cookDone** | "Bloop-ding": sine sweep 440 → 880 Hz over 90 ms (env 4/90/0/10), then a 1318 Hz (E6) sine bell starting at 80 ms, env 3/—/0 with exp decay over 380 ms, with a 2636 Hz partial at 0.2 relative decaying over 200 ms. | 0.60 |
| **washDone** | Water-drop pair: two sine "plinks", `j(1250,.05)` Hz dropping exp to 800 Hz over 70 ms, env 2/70/0/15, second one at +90 ms and pitch ×1.25, 0.7 of the first; a short pink noise `bandpass 3000 Hz Q 2` swish under it, env 5/80/0/20, 0.15. | 0.40 |
| **pickup** | "Pop": sine `j(520,.06)` Hz rising exp to 980 Hz over 55 ms, env 2/60/0/12; plus triangle one octave up at 0.3 with the same sweep. Total about 80 ms. | 0.40 |
| **place** | "Tap": sine `j(330,.06)` Hz falling exp to 180 Hz over 50 ms, env 1/55/0/12; brown noise through lowpass 1200 Hz env 1/25/0/8 at 0.4. About 75 ms. | 0.35 |
| **throw** | Short upward swish: pink noise bandpass sweep 700 → 2200 Hz over 140 ms, Q 2, env 8/100/0/30, plus `pickup` at 0.5. | 0.35 |
| **catch** | A `place` tap at pitch ×1.3 followed 40 ms later by a `pickup` pop at pitch ×1.2, both at 0.8 of their normal level (a satisfying "snap"). | 0.40 |
| **trash** | Descending "whump-flap": triangle 300 → 110 Hz over 180 ms, env 3/190/0/20; brown noise lowpass 700 Hz env 5/150/0/30 at 0.5; a second `place`-like tap at +120 ms at 0.4. | 0.40 |
| **orderNew** | Quiet "paper ticket" notification: two sines 988 Hz (B5) at 0 ms and 1319 Hz (E6) at 90 ms, each env 3/—/0 decaying exp over 130 ms. | 0.30 |
| **serve** | The reference "ding": sine 1047 Hz (C6) with an exp decay over 700 ms (attack 3 ms) plus partials at 2093 Hz (0.3, decay 400 ms) and 3136 Hz (0.12, decay 250 ms); a faint 60 ms pink noise click at the start at 0.1. | 1.00 |
| **success** | Short jingle, 4 notes of a C major arpeggio, triangle plus sine at the octave (0.3), each note 3/—/0 with exp decay: C5 523 Hz @0 ms (120 ms), E5 659 Hz @90 ms (120 ms), G5 784 Hz @180 ms (120 ms), C6 1047 Hz @270 ms (420 ms). Total 700 ms. Starts at the same moment as `serve`'s ding, so it is mixed at 0.7 of its own level. Played with `gain` 1 for combo 1 and the same notes pitched ×1.122 (D major) for combo ≥ 3 so a combo feels bigger. | 0.70 |
| **expired** | Grumpy customer grumble, "hrm-grr-mph" (**as built, design refresh:** it replaces the "bwomp" buzzer first planned here): sawtooth 138 Hz and a second sawtooth at 129 Hz (detuned), each at half level, through lowpass 520 Hz, Q 3.2; both glide down by the same ratio (138 → 82 Hz) over 520 ms; three pulses of 170 ms at 0, 190 and 370 ms, each env 10/—/0 hold to 60 ms then exp release over 110 ms. Total 540 ms. | 0.55 |
| **reject** | "Uh-uh": two short sine blips, 330 Hz then 262 Hz, each 70 ms with env 4/70/0/15, 90 ms apart, through lowpass 1500 Hz. | 0.40 |
| **burnWarning** | Three alert beeps: sine 880 Hz (A5), each 70 ms (env 4/—/0/20), at 0, 140 and 280 ms, with an overtone sine at 1760 Hz at 0.2. Slightly increase each beep by 4% in pitch (880, 915, 951 Hz) so they feel urgent but not harsh. | 0.55 |
| **burnt** | "Fsss-poof": pink noise lowpass sweeping 3500 → 500 Hz over 320 ms, env 5/300/0/20, plus a triangle 170 → 80 Hz over 200 ms at 0.5. | 0.45 |
| **fireStart** | "Whoomp" ignition: brown noise through lowpass sweeping 200 → 2200 Hz over 250 ms, env 10/250/0/120 (rises and falls); a sine 90 Hz thump env 2/120/0/30 at 0.7; then a quick burst of three white-noise crackle ticks (see fire loop) at +200, +260, +340 ms. | 0.55 |
| **fireOut** | "Pssh-ahh": pink noise highpass 1500 Hz then bandpass 4000 Hz Q 0.8, env 10/—/ hold 180 ms / exp release over 300 ms; a sine glide 700 → 300 Hz over 400 ms at 0.2 relative (relief). | 0.40 |
| **countdownTick** | Sine 660 Hz (E5) 100 ms, env 3/100/0/25 with a 1320 Hz partial at 0.2. The same sound is used for 3, 2 and 1. | 0.55 |
| **countdownGo** | Brighter and longer: sine 1047 Hz (C6) plus triangle 1319 Hz (E6) at 0.5 and sine 1568 Hz (G6) at 0.3, all together, env 3/—/0 with exp decay over 450 ms; rising pitch sweep of the fundamental from 880 → 1047 Hz in the first 40 ms. | 0.80 |
| **hurry** | 30 seconds left. Seven notes, three quick pairs climbing into a held one: G5 784 Hz @0 and @70 ms, B flat 5 932 Hz @170 and @240 ms, C6 1047 Hz @340 and @410 ms (each 3/50), F6 1397 Hz @520 ms (3/320). Each note a triangle (0.7) through an 8 kHz lowpass with a sine an octave below (0.3). Total about 0.85 s. Played once, by the web track, when a running match crosses 30 s; one at a time. | 0.80 |
| **fanfare1** | One star, modest. Notes (triangle + sine octave-up at 0.25, each 3/—/0 exp decay): G4 392 Hz @0 (160 ms), C5 523 Hz @170 (160 ms), E5 659 Hz @340 (500 ms), with a quiet C4+E4 pad (sine, 0.2) under the last note for 500 ms. Total about 0.9 s. | 0.75 |
| **fanfare2** | Two stars. `fanfare1`'s three notes then continue: G5 784 Hz @500 (160 ms), C6 1047 Hz @670 (700 ms). A C-major pad C4 E4 G4 (sine, 0.2) under the last note. Total about 1.4 s. | 0.80 |
| **fanfare3** | Three stars, the big one. Run: C5 @0, E5 @120, G5 @240, C6 @360 (each 130 ms, triangle with sine octave-up), then a held chord C5 E5 G5 C6 (triangle, 0.6 each) from 520 ms for 1100 ms, with a shimmer: sine 2093 Hz and 2637 Hz at 0.15 with a 7 Hz amplitude tremolo (depth 0.5); three bell "ding"s (the `serve` recipe at 0.5, pitched ×1.5) at 560, 760 and 960 ms. Total about 1.8 s. | 0.85 |
| **uiClick** | Soft pop: sine 700 → 500 Hz over 40 ms, env 2/50/0/10; triangle 1400 Hz at 0.15 for 25 ms. About 60 ms. | 0.30 |
| **uiHover** | Barely-there tick: sine `j(1200,.03)` Hz, env 2/25/0/10. About 35 ms. | 0.10 |
| **playerLeft** | Two falling sines, 523 Hz then 392 Hz, 110 ms each, env 4/110/0/20, lowpass 2000 Hz. | 0.30 |
| **playerBack** | Two rising sines, 392 Hz then 523 Hz, same envelope. | 0.30 |

### Looping sounds

Every loop is built from a looping noise source (random start offset) shaped by filters and slowly modulated by LFOs or randomly scheduled events, with a 60 ms attack fade-in and an 80 ms fade-out on `stopLoop`. Loop gains are intentionally low because several run at once. Levels are the steady-state loop gain relative to the ding.

| Name | Recipe | Level |
|---|---|---|
| **boil** | Bubbling. Base: brown noise through lowpass 500 Hz (the water body) at 0.4. Bubbles: the loop's `tick` (driven by the engine's 100 ms interval, scheduling ahead in batches) emits "blip" voices at random intervals of 60–220 ms: sine `j(300,.5)` Hz (range 180–450) sweeping exp upward by ×1.8 over `j(45,.4)` ms, env 2/45/0/10, peak `j(0.35,.5)`. Faster bubbling is not needed: the loop is the same for the whole cook. | 0.30 |
| **fry** | Sizzle. White noise through highpass 3000 Hz, then lowpass 7500 Hz at 0.35; a slow gain LFO (sine 3.1 Hz, depth 0.25 of the level) so it breathes. Plus random "pops" every 80–300 ms: white-noise 6 ms ticks through bandpass `j(4500,.3)` Hz Q 3 at peak `j(0.4,.5)`. | 0.30 |
| **steam** | Hiss. Pink noise through bandpass 2800 Hz, Q 0.5, then lowpass 6000 Hz; gain LFO sine 0.7 Hz with depth 0.3; a second lowpass-swept layer: lowpass frequency LFO 0.4 Hz between 1800 and 3200 Hz. No pops. | 0.22 |
| **grill** | Crackle, drier than fry. Brown noise lowpass 400 Hz as a low bed at 0.15, plus random "crack" ticks every 50–250 ms: white noise 3–8 ms through bandpass `j(2500,.5)` Hz Q 2 at peak `j(0.5,.6)`, and 1 in 6 ticks a louder "snap" (8 ms, triangle 180 Hz plus noise) at 0.7. | 0.28 |
| **fire** | Roaring crackle, louder and lower than grill. Brown noise lowpass 900 Hz with a gain LFO (sine 5 Hz plus a second at 8.3 Hz, depth 0.35) as the "roar" at 0.5; crackles every 40–180 ms: white noise 4–12 ms bandpass `j(1800,.5)` Hz Q 1.5 at peak `j(0.55,.6)`; a slow flicker: the lowpass cutoff drifts 700 → 1100 Hz with a 0.5 Hz LFO. Should read as alarming but not harsh: no content above 6 kHz. | 0.45 |
| **extinguisher** | Hissy spray. White noise through bandpass 5000 Hz Q 0.6 then lowpass 8000 Hz, at 0.6; layered pink noise lowpass 2500 Hz at 0.4; a gain LFO (sine 14 Hz, depth 0.1) for turbulence; the bandpass centre drifts 4500 → 5500 Hz with a 0.3 Hz LFO. | 0.30 |

### Rate limits and polyphony per sound

| Name | Min gap between starts | Max at once |
|---|---|---|
| footstep | 60 ms | 6 |
| chop | 80 ms | 3 |
| pickup, place, throw, catch, trash | 40 ms | 4 each |
| uiHover | 30 ms | 1 |
| uiClick | 30 ms | 2 |
| burnWarning | 250 ms | 2 |
| serve, success | 120 ms | 2 |
| everything else | 20 ms | 3 |

The whole engine also allows at most 30 one-shot starts in any rolling 1000 ms; anything beyond is skipped.

## Music

An original 8-bar loop. Nothing is based on an existing tune.

- **Key and mode:** F major. **Time:** 4/4. **Tempo:** 108 BPM normal, 150 BPM in the last 30 s (ratio 1.389). One loop is 8 bars = 32 beats = 17.8 s at 108 BPM, 12.8 s at 150 BPM.
- **Chord progression** (one chord per bar unless stated): `Fmaj7 | Am7 | Dm7 | Gm7 (beats 1-2) C7 (beats 3-4) | Fmaj7 | Bbmaj7 | Gm7 | C7sus4 (beat 1) C7 (beats 2-4)`. The last bar ends on the dominant so the loop lands back on `Fmaj7` with a lift.
- **Note data** as MIDI numbers (60 = C4, A4 = 69). Positions and lengths are in beats from the start of the bar.

Chord voicings, held for their span (pad):

| Chord | MIDI notes |
|---|---|
| Fmaj7 | 57 60 64 |
| Am7 | 55 60 64 |
| Dm7 | 57 60 65 |
| Gm7 | 58 62 65 |
| C7 | 58 64 67 |
| Bbmaj7 | 57 62 65 |
| C7sus4 | 58 65 67 |

Bass roots per bar (MIDI): `41, 45, 38, 43|48, 41, 46, 43, 48`. Bass pattern in each bar span: root at beat 0 (0.75 long), the root plus 7 semitones at beat 1.5 (0.5), root at beat 2 (0.75), root plus 12 at beat 3.5 (0.5). In bar 4 the pattern is cut in half: G (0.75) at beat 0, G+7 at beat 1.25 (0.5), C (0.75) at beat 2, C+7 at beat 3.25 (0.5). In bar 8, C7sus4 gets only a single C (0.9 long) at beat 0, then the usual pattern shifted to start at beat 1.

Melody (note = MIDI, then start beat inside the bar, length in beats; a rest is a gap):

| Bar | Notes (MIDI @start/length) |
|---|---|
| 1 | 69@0/.5, 72@.5/.5, 77@1/1, 76@2/.5, 72@2.5/.5, 69@3/1 |
| 2 | 76@0/1, 72@1/.5, 69@1.5/.5, 67@2/1 (rest on beat 4) |
| 3 | 74@0/.5, 77@.5/.5, 69@1/1, 74@2/1, 72@3/.5, 69@3.5/.5 |
| 4 | 70@0/1, 67@1/.5, 70@1.5/.5, 72@2/1, 76@3/.5 (half rest) |
| 5 | 77@0/1, 76@1/.5, 72@1.5/.5, 69@2/1, 72@3/1 |
| 6 | 74@0/1, 72@1/.5, 70@1.5/.5, 69@2/1 (rest on beat 4) |
| 7 | 67@0/.5, 70@.5/.5, 74@1/1, 72@2/.5, 70@2.5/.5, 67@3/1 |
| 8 | 77@0/1, 76@1/1, 72@2/1 (rest on beat 4) |

Second time through the loop (every odd pass, counted from 0) the melody is transposed up one octave for bars 5-6 only, for variety. Each melody note's start time gets `±8 ms` of random humanising, and its velocity (peak gain) varies by `±10%`.

### Instruments

| Part | Recipe | Peak gain before music bus |
|---|---|---|
| **Melody** ("marimba-pluck") | Sine at the note's frequency plus a triangle at 2× frequency at 0.25 and a sine at 4× frequency at 0.08 (decays faster); env 4 ms attack, exp decay over `min(length × beat, 420 ms)`, release 60 ms; the whole voice through lowpass at 4500 Hz. Notes at or above 77 (F5) get 10% more decay time. | 0.20 |
| **Pad** | Three triangles per chord note at `f`, `f × 1.004` and `f × 0.996` (slow detune chorus), summed through lowpass 1400 Hz, Q 0.5; attack 220 ms, sustain, release 350 ms; chord changes crossfade because release overlaps the next attack. | 0.05 per note (3 notes) |
| **Bass** | Triangle at the note frequency plus a sine at the same frequency at 0.6, through lowpass 600 Hz; env 6/(length × beat × 0.85)/0.4 sustain/80 release. | 0.28 |
| **Kick** | Sine 120 → 45 Hz over 120 ms, env 2/130/0/10. On beats 1 and 3; in the last 30 s also on beats 2 and 4, at 0.20. | 0.30 |
| **Brush snare** | White noise through bandpass 2800 Hz Q 0.7, env 3/110/0/20, on beats 2 and 4. | 0.07 |
| **Hat** | White noise through highpass 7000 Hz, env 1/35/0/10, on every off-beat eighth (beat + 0.5), alternating peak 0.05 and 0.03. | 0.05 |

### Scheduler and tempo change

- A lookahead scheduler runs every 25 ms from the injected timer and schedules every event whose start time is before `ctx.currentTime + 0.15 s`. Each scheduled note is created and stopped with absolute times, so a late timer tick never glitches.
- The song position is kept as an event index (a flattened, sorted list of `{ beat, kind, midi, length }` for the 32 beats) plus a loop counter. `secondsPerBeat = 60 / (bpm × tempoScale)`.
- `setMusicTempo("final")` sets a target scale of 150/108 = 1.3889 and the live scale moves toward it by linear interpolation over 2 seconds measured in the scheduler (each scheduling pass advances the live scale by `elapsed / 2 s` of the difference, so tempo glides rather than jumps). Pitch does not change. In `final` mode the hat also plays on the on-beat sixteenths ("1e&a" shaker layer) at peak 0.045, the kick also plays on beats 2 and 4, and the pad lowpass opens from 1400 to 2200 Hz, so the music sounds more urgent as well as faster. `setMusicTempo("normal")` reverses it and is used at the start of every match so a previous final state does not leak.
- `startMusic()` fades in over 400 ms from bar 1; `stopMusic()` fades the music bus gain to 0 over `fadeMs` and then clears the scheduler and stops every live node. Calling `startMusic()` while already playing is a no-op.

## Engineering notes

- **Graph:** `voice → (pan) → sfxBus (gain) → masterGain → compressor (DynamicsCompressor) → destination`, and `music nodes → musicBus (gain) → masterGain`. Loops pass through `sfxBus` as well, each with its own gain node. Compressor settings: threshold -14 dB, knee 10 dB, ratio 6, attack 3 ms, release 200 ms. A final `makeup gain` is not used.
- **Volume mapping:** bus gain = `v²` (so 0.5 on the slider is about -12 dB), applied with `setTargetAtTime(v², now, 0.02)`. `setVolumes` before `unlock()` stores the values and applies them as the initial bus values when the buses are built.
- **Voice pool:** one-shots and loops have separate pools (default 24 and 10). When a pool is full, the oldest voice is stolen: its voice gain ramps to 0 over 15 ms (`setTargetAtTime`) and its sources are stopped at `now + 0.05`, then it is cleaned up like any other. Stealing a loop removes its key from `activeLoopKeys()`.
- **Cleanup:** the `Voice` helper counts its sources; each source's `onended` decrements the count and, at zero, disconnects every node of the voice and removes it from the pool. Loops are cleaned up the same way after `stopLoop`'s fade.
- **Context state:** `suspend()` calls `ctx.suspend()`; `resume()` calls `ctx.resume()`. If the browser reports the context as `interrupted` or `suspended` after a gesture, `unlock()` retries `resume()`. The music scheduler timer keeps ticking while suspended (the audio clock stops, so nothing is scheduled twice).
- **Dispose:** stops music and loops, stops and disconnects every live voice, clears timers, closes the context, sets state `"disposed"`. All later calls are no-ops.

## Tasks

### Task 1: Engine core, buses and test fake

**Difficulty:** hard. Several decisions (clean-up accounting, the voice pool, no-node-before-unlock, a faithful fake) affect every other task.
**Milestone:** 6.5
**Depends on:** none.
**Files:**
- Create `apps/web/src/audio/types.ts`
- Create `apps/web/src/audio/engine.ts`
- Create `apps/web/src/audio/voice.ts`
- Create `apps/web/src/audio/voice-pool.ts`
- Create `apps/web/src/audio/rate-limiter.ts`
- Create `apps/web/src/audio/noise.ts`
- Create `apps/web/src/audio/index.ts`
- Create `apps/web/src/audio/testing/fake-audio-context.ts`
- Create `apps/web/src/audio/testing/fake-audio-context.test.ts`
- Create `apps/web/src/audio/voice-pool.test.ts`, `apps/web/src/audio/rate-limiter.test.ts`, `apps/web/src/audio/engine.test.ts`

**Interfaces:**
- Consumes: the browser `AudioContext` type; `GameEvent` is not needed yet.
- Produces: everything in "Public API" except `mapEvent`, `attachVisibilityHandling`, `mountSoundBoard` and the real sounds. The engine reads a registry: `export type OneShotSynth = (voice: Voice, params: SynthParams) => void` and `export type LoopSynth = (voice: Voice, params: SynthParams) => LoopHandle`, with
  ```ts
  export interface SynthParams { random: () => number; pitch: number; gain: number; noise: NoiseBuffers; counter: number }
  export interface NoiseBuffers { white: AudioBuffer; pink: AudioBuffer; brown: AudioBuffer }
  export interface LoopHandle { tick?(now: number, until: number): void }   // schedules ahead random events
  export const oneShotRegistry: Partial<Record<OneShotName, OneShotSynth>>;
  export const loopRegistry: Partial<Record<LoopName, LoopSynth>>;
  ```
  Later tasks add entries to these two registries in their own files (`registry.ts` imports them), so tasks 2–5 do not edit `engine.ts`. In this task the registries hold one placeholder test sound each (`uiClick` and `boil`, a 50 ms sine) that Tasks 3 and 5 replace.
- `createAudioEngine` (options as in Public API) and a `class FakeAudioContext` plus `createFakeContext()` in `testing/fake-audio-context.ts`.
- `Voice` (in `voice.ts`):
  ```ts
  export interface Voice {
    readonly ctx: AudioContext;
    readonly out: GainNode;          // the voice's output gain; envelope here
    readonly t0: number;             // start time (ctx.currentTime)
    osc(type: OscillatorType, freq: number): OscillatorNode;
    noise(kind: "white" | "pink" | "brown", loop?: boolean): AudioBufferSourceNode;
    filter(type: BiquadFilterType, freq: number, q?: number): BiquadFilterNode;
    gain(value?: number): GainNode;
    start(source: AudioScheduledSourceNode, when: number): void;
    stop(source: AudioScheduledSourceNode, when: number): void;
    env(param: AudioParam, points: ReadonlyArray<readonly ["set" | "lin" | "exp", number, number]>): void;
  }
  ```
  (`env` writes a list of `[kind, value, timeSeconds]` automation points, enforcing the 3 ms minimum attack and the 0.0001 floor for exponential ramps.)

**Behaviour:**
- `createAudioEngine` creates nothing: no context, no timer. State is `"locked"`.
- `unlock()` calls `createContext()` once, builds: `sfxBus`, `musicBus`, `masterGain`, one `DynamicsCompressor` (settings in "Engineering notes") and wires `bus → master → compressor → destination`; builds the three noise buffers (2 s, mono, context sample rate); applies stored volumes; awaits `ctx.resume()`; state becomes `"running"`. Calling again is idempotent (no second context). Two concurrent calls share one promise.
- `play(name, options)`: returns false when state is not `"running"`, when no synth is registered, when the rate limiter or the 30-per-second cap refuses, or when options are invalid after clamping (gain clamped to 0–1, pitch 0.5–2, pan -1–1). Otherwise creates a `Voice` (output gain 1 × option gain × the sound's level, connected to `sfxBus` through an optional `StereoPanner`), runs the synth, records it in the one-shot pool (stealing the oldest when over the cap), and returns true.
- `startLoop(name, key, options)`: ignored when not running; if the key is already active, ignored (the loop is not restarted); else creates a loop voice with a 60 ms fade-in, stored under the key in the loop pool (stealing the oldest when over `maxLoopVoices`). The engine drives `LoopHandle.tick` from a 100 ms interval (started with the first loop, cleared when there are none).
- `stopLoop(key)`: 80 ms fade-out via `setTargetAtTime`, sources stopped at +0.2 s, then cleanup. `stopAllLoops` does this for every key. The key is removed from `activeLoopKeys()` immediately.
- `setVolumes(v)`: clamps each to 0–1, stores, and if running applies `setTargetAtTime(v*v, now, 0.02)` to master, music and sfx gains.
- `suspend`/`resume`: delegate to the context when it exists; update `state` (`"suspended"` / `"running"`).
- `dispose()`: stop all loops and voices, clear timers, `ctx.close()`, state `"disposed"`; idempotent.
- Rate limiter: `createRateLimiter(config: Record<string, { minGapMs: number }>, globalMaxPerSecond: number, now: () => number): { allow(name: string): boolean }`. The refusal does not consume a slot. Entries older than 1000 ms are dropped from the rolling window.
- Voice pool: `createVoicePool<T>(max: number, release: (t: T) => void): { add(id, t): void; remove(id): void; size(): number; ids(): string[] }`; `add` over the cap calls `release` on the oldest first.
- Fake context (`FakeAudioContext`): records every created node in `nodes: FakeNode[]` with `kind` (oscillator, buffersource, gain, biquad, panner, compressor), `connections`, `disconnected`, `started`, `stoppedAt`, per-param automation log (`setValueAtTime`, `linearRampToValueAtTime`, `exponentialRampToValueAtTime`, `setTargetAtTime`, `cancelScheduledValues`); has `currentTime` (settable via `advance(seconds)`, which also fires `onended` on every source whose `stoppedAt <= currentTime`, in order), `state`, `sampleRate`, `destination`, `createBuffer` returning an object with `getChannelData`, `resume`, `suspend`, `close` (updating `state`), counters `contextsCreated` (static) for the "nothing before unlock" test. It implements only the Web Audio members the engine uses.

**Tests (write first):**
- `createAudioEngine()` with a factory spy: factory is not called and `state === "locked"`.
- `play("uiClick")` before unlock returns false and creates no node (`fake.nodes.length === 0`, factory still uncalled).
- `startLoop("boil","a")` before unlock leaves `activeLoopKeys()` empty and creates no node.
- `unlock()` twice calls the factory once; concurrent `unlock()` calls resolve to the same state; state is `"running"`.
- After unlock the graph contains: sfx gain, music gain, master gain, one compressor; the compressor is connected to `destination`; sfx and music are connected to master; master to compressor.
- `setVolumes({master:.5,music:.25,sfx:1})` before unlock then `unlock()`: the bus gains' last scheduled targets are 0.25, 0.0625 and 1 (square mapping); after unlock, a second `setVolumes` logs `setTargetAtTime` calls with target `v*v` on the right bus; values above 1 and below 0 are clamped; `getVolumes()` returns the clamped values.
- Voice cap: with `maxOneShotVoices: 3` and a registry sound that lasts 1 s, three `play` calls (time advanced 100 ms between so the rate limiter allows them) keep 3 voices; the 4th steals the first: its output gain gets a `setTargetAtTime` to 0, its source is stopped, and after `advance(0.1)` it is disconnected; the pool size stays 3.
- Rate limiter: `allow("chop")` true, then false 40 ms later, true 90 ms later (with a 80 ms gap); a refused call does not move the window; the global cap of 30 per 1000 ms refuses the 31st call and allows again after the window passes.
- Loop by key: `startLoop("boil","pot:1")` and `("fry","pan:2")` both active; a second `startLoop("boil","pot:1")` creates no new nodes; `stopLoop("pot:1")` removes only that key immediately, fades its gain, and after `advance(0.5)` its nodes are disconnected while `pan:2` is untouched; `stopLoop("nope")` does nothing and does not throw; `stopAllLoops` empties the list.
- Loop cap: with `maxLoopVoices: 2`, a third loop steals the oldest key.
- Clean-up: after a one-shot's duration and `advance`, every node of that voice has `disconnected === true` and every source `stoppedAt` is set (no leaks); node counts return to the baseline after 100 sounds.
- No clicks: for every voice created in tests, the output gain's first automation is a `setValueAtTime(0.0001 or 0)` followed by a ramp of at least 3 ms, and no exponential ramp targets 0.
- `suspend()` calls the fake's `suspend` and sets `"suspended"`; `resume()` sets `"running"`; both before unlock are no-ops.
- `dispose()`: state `"disposed"`, `ctx.close` called once, all nodes disconnected, `play` returns false afterward, a second `dispose()` does not throw.
- `pan` option: `play(..., { pan: 0.5 })` adds a panner node with `pan.value` 0.5; `pan: 0` adds none.
- Fake self-test: `advance` fires `onended` for stopped sources in time order and not for unstopped ones.

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/audio` passes with no warnings, `pnpm --filter @kc/web typecheck` is clean, and one commit contains only the files above.

### Task 2: Synthesis primitives and movement/handling sounds

**Difficulty:** medium. The recipes are specified, but the shared envelope and sweep helpers must be clean and the sounds must be checked for leaks and clicks.
**Milestone:** 6.5
**Depends on:** Task 1.
**Files:**
- Create `apps/web/src/audio/synth/primitives.ts`, `apps/web/src/audio/synth/handling.ts`, `apps/web/src/audio/synth/handling.test.ts`
- Edit `apps/web/src/audio/registry.ts` (create it in this task; Tasks 3–5 each add one import line and one spread to it) and replace the placeholder entries Task 1 left for these names

**Interfaces:**
- Consumes: `Voice`, `SynthParams`, `OneShotSynth` from Task 1.
- Produces in `primitives.ts`:
  ```ts
  export function tone(v: Voice, o: { type: OscillatorType; from: number; to?: number; sweepMs?: number; at?: number; attackMs?: number; decayMs: number; peak: number; lowpass?: number }): void;
  export function noiseBurst(v: Voice, o: { kind: "white" | "pink" | "brown"; filter?: { type: BiquadFilterType; from: number; to?: number; sweepMs?: number; q?: number }[]; at?: number; attackMs?: number; decayMs: number; peak: number }): void;
  export function jitter(random: () => number, centre: number, spread: number): number;   // centre × (1 ± spread)
  export const midiToHz: (m: number) => number;
  ```
  All helpers apply the 3 ms minimum attack, an exponential decay to 0.0001, and schedule `stop` at the end of the release (+15 ms).
- Produces sounds registered in `oneShotRegistry`: `footstep`, `dash`, `chop`, `pickup`, `place`, `throw`, `catch`, `trash`.

**Behaviour:** implement the recipes for exactly those eight sounds from "Sound design", with the levels and random variation listed. `footstep` alternates the foot flag using `params.counter` (even/odd); `chop` raises pitch ×1.12 on every 3rd call using `params.counter`. Each sound's total scheduled length must not exceed its stated length by more than 30 ms.

**Tests (write first), using the fake context, seeded random and a registry call per sound:**
- `jitter(() => 0, 100, 0.1)` is 90, `jitter(() => 1, 100, 0.1)` is just under 110, `jitter(() => 0.5, 100, 0.1)` is 100.
- Each of the eight sounds creates at least one oscillator or noise source, all sources get `start` and `stop`, and the last `stoppedAt` is within the stated duration plus 30 ms.
- No source of any of the eight sounds exceeds peak gain 1 (check the automation values), and no `exponentialRampToValueAtTime` target is 0.
- Two `footstep` calls with different seeds produce different start frequencies; two calls with the same seed are identical.
- `footstep` call 0 and call 1 differ by about 7% in pitch (foot alternation); `chop` call 2 (the 3rd) has base frequency about 1.12× call 0 when random is fixed.
- `pitch: 2` doubles the frequency of the first oscillator versus `pitch: 1` for `pickup`.
- Noise sources start at a random offset (the `start` call's second argument is between 0 and 1.5).

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/audio/synth/handling.test.ts` passes, plus the full audio suite stays green; one commit of those files.

### Task 3: Station and cooking sounds, one-shots and loops

**Difficulty:** hard. The four cooking loops use randomly scheduled micro-events and must stay efficient, leak-free, and independent when several overlap.
**Milestone:** 6.5
**Depends on:** Task 1, Task 2 (the primitives).
**Files:**
- Create `apps/web/src/audio/synth/kitchen.ts`, `apps/web/src/audio/synth/loops.ts`, `apps/web/src/audio/synth/kitchen.test.ts`, `apps/web/src/audio/synth/loops.test.ts`
- Edit `apps/web/src/audio/registry.ts`

**Interfaces:**
- Consumes: Task 1 and 2 types and helpers.
- Produces in `oneShotRegistry`: `chopDone`, `cookDone`, `washDone`, `burnWarning`, `burnt`, `fireStart`, `fireOut`. Produces in `loopRegistry`: `boil`, `fry`, `steam`, `grill`, `fire`, `extinguisher`. A loop synth returns a `LoopHandle` whose `tick(now, until)` schedules the random micro-events (bubbles, pops, cracks) whose start time lies in `[now, until)`. A micro-event is a short child voice sharing the loop's voice gain. The loop keeps an internal "next event time", never creating more than 12 child events per tick.

**Behaviour:**
- One-shots from "Sound design".
- Loops from "Sound design", using the specified filters, LFOs and event intervals. LFOs are `OscillatorNode`s feeding `gain.gain` or `filter.frequency` through a scaling gain; the LFO oscillators are registered with the voice so they stop with it.
- Each loop start picks its own random noise offset and its own LFO start phase, so two pots boiling at once do not sound phase-locked.
- Loop micro-events draw random numbers from the injected `random`, so tests are deterministic.
- A child event is cleaned up by the same `Voice` accounting (they count toward the parent voice's source counter, and the parent's disconnect waits for all of them).

**Tests (write first):**
- Each of the seven one-shots creates sources that all stop within the stated duration plus 30 ms, none exceeds peak gain 1.
- `burnWarning` creates three oscillators starting at about 0, 140 and 280 ms with frequencies about 880, 915 and 951 Hz (seed fixed, jitter 0).
- Each loop: after `startLoop`, a sustained noise source exists with `loop === true`; the fade-in is at least 60 ms; `tick(now, now+0.1)` called repeatedly creates child events only for `boil`, `fry`, `grill`, `fire` and none for `steam` and `extinguisher`.
- With a seeded `random`, the bubble intervals for `boil` are between 60 and 220 ms and its bubble frequencies between 180 and 450 Hz (check the first 50 events).
- `fry` pop ticks are between 80 and 300 ms apart; `grill` snap ratio over 600 events is within 1/6 ± 0.05; `fire` crackle gaps between 40 and 180 ms.
- Two loops of the same name started with different keys have different noise `start` offsets (different seeds) and different LFO phases.
- 600 ticks of `fire` leave no node count growth after `advance` (children clean up): total live nodes stays bounded (under 60).
- Stopping a loop stops its child events from being scheduled (a `tick` after `stopLoop` creates nothing).
- No loop contains a `biquad` lowpass or bandpass centre above 8000 Hz, and the fire loop none above 6000 Hz.

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/audio/synth` passes with no warnings; one commit of those files.

### Task 4: Feedback, UI and countdown sounds

**Difficulty:** easy. Mechanical application of the primitives to specified recipes, with no loops.
**Milestone:** 6.5
**Depends on:** Task 1, Task 2.
**Files:**
- Create `apps/web/src/audio/synth/feedback.ts`, `apps/web/src/audio/synth/feedback.test.ts`
- Edit `apps/web/src/audio/registry.ts`

**Interfaces:**
- Consumes: `tone`, `noiseBurst`, `midiToHz`, `jitter` from Task 2.
- Produces in `oneShotRegistry`: `orderNew`, `serve`, `success`, `expired`, `reject`, `countdownTick`, `countdownGo`, `uiClick`, `uiHover`, `playerLeft`, `playerBack`. (These replace the Task 1 placeholder for `uiClick`.)

**Behaviour:** the recipes in "Sound design". `success` reads `params.pitch` only (the web track passes pitch ×1.122 for combo ≥ 3 through `PlayOptions.pitch`, which `mapEvent` sets in Task 7). `serve` is the 1.00 loudness reference: its peak gain must be the largest of all sounds' level constants (asserted in a test through the exported `SOUND_LEVELS` table in `synth/levels.ts`, created in this task, listing every `OneShotName` with its level from the "Sound design" table; Tasks 2, 3 and 5 import their levels from it, so create the file with all 28 entries now).

**Tests (write first):**
- Every sound here starts and stops all its sources within its stated duration plus 30 ms, never exceeds peak gain 1, and uses no exponential ramp to 0.
- `serve` has three oscillators at 1047, 2093 and 3136 Hz with relative peaks about 1, 0.3, 0.12; it is the highest level in `SOUND_LEVELS`; `SOUND_LEVELS` has an entry for every member of `OneShotName` (compile-time exhaustive via `satisfies Record<OneShotName, number>`).
- `success` has four notes at 523, 659, 784 and 1047 Hz at start offsets 0, 90, 180, 270 ms; with `pitch: 1.122` they are all 12% higher.
- `expired` has three pulses (0–170, 190–360 and 370–540 ms) and its oscillator frequency ends below where it began (**as built, design refresh**; two pulses before).
- `countdownTick` and `countdownGo` both exist; `countdownGo` lasts at least 400 ms and `countdownTick` at most 140 ms.
- `uiHover` is the quietest entry in `SOUND_LEVELS`.

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/audio/synth/feedback.test.ts` passes; one commit of those files.

### Task 5: Results fanfares

**Difficulty:** medium. Musical note layouts need care, though the recipes are fully specified.
**Milestone:** 6.5
**Depends on:** Task 1, Task 2, and the `SOUND_LEVELS` table from Task 4.
**Files:**
- Create `apps/web/src/audio/synth/fanfare.ts`, `apps/web/src/audio/synth/fanfare.test.ts`
- Edit `apps/web/src/audio/registry.ts`

**Interfaces:**
- Consumes: primitives from Task 2, `SOUND_LEVELS` from Task 4 (if Task 4 has not landed, create `synth/levels.ts` as described in Task 4 and Task 4 adopts it; the orchestrator should run Task 4 first).
- Produces in `oneShotRegistry`: `fanfare1`, `fanfare2`, `fanfare3`.

**Behaviour:** the three recipes in "Sound design", built from a shared `playNotes(v, notes)` helper in `fanfare.ts` that creates a triangle plus an octave sine per note. Durations: about 0.9 s, 1.4 s, 1.8 s (within 80 ms). Each fanfare is a single voice so the cap counts it as one.

**Tests (write first):**
- `fanfare1` has notes at 392, 523 and 659 Hz at 0, 170 and 340 ms; `fanfare2` contains those three plus 784 Hz @500 ms and 1047 Hz @670 ms; `fanfare3` has the run 523, 659, 784, 1047 Hz at 0, 120, 240, 360 ms, plus a chord of those four starting at 520 ms and three extra `serve`-style bell partials at 560, 760 and 960 ms.
- Total durations: `fanfare1` 0.8–1.0 s, `fanfare2` 1.3–1.5 s, `fanfare3` 1.7–1.9 s.
- Strictly increasing "richness": `fanfare3` creates more oscillators than `fanfare2`, which creates more than `fanfare1`.
- Peak gains are at most 1 and the levels are ordered `fanfare1 < fanfare2 < fanfare3` in `SOUND_LEVELS`.
- All nodes are disconnected after the duration plus 100 ms.

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/audio/synth/fanfare.test.ts` passes; one commit of those files.

### Task 6: Music sequencer

**Difficulty:** hard. Scheduler timing, loop wrap-around, the gradual tempo change and a clean stop all need care.
**Milestone:** 6.5
**Depends on:** Task 1, Task 2 (for `tone`, `noiseBurst`, `midiToHz`).
**Files:**
- Create `apps/web/src/audio/music/song.ts`, `apps/web/src/audio/music/song.test.ts`, `apps/web/src/audio/music/sequencer.ts`, `apps/web/src/audio/music/sequencer.test.ts`, `apps/web/src/audio/music/instruments.ts`
- Edit `apps/web/src/audio/engine.ts` only to replace the three music no-op methods with calls into the sequencer (this is the one allowed edit to Task 1's file; keep it to those three methods plus `isMusicPlaying`).

**Interfaces:**
- Consumes: `Voice` and the engine's `musicBus` and timer from Task 1; primitives from Task 2.
- Produces:
  ```ts
  // song.ts: pure data
  export type PartKind = "melody" | "pad" | "bass" | "kick" | "snare" | "hat";
  export interface SongEvent { beat: number; kind: PartKind; midi: number; length: number }   // beat 0..32
  export const BARS = 8; export const BEATS_PER_BAR = 4; export const SONG: readonly SongEvent[];
  export const NORMAL_BPM = 108; export const FINAL_BPM = 150;
  // sequencer.ts
  export interface Sequencer {
    start(): void; stop(fadeMs: number): void;
    setTempo(mode: "normal" | "final"): void;
    isPlaying(): boolean; currentBpm(): number;
    dispose(): void;
  }
  export function createSequencer(deps: { ctx: AudioContext; out: AudioNode; noise: NoiseBuffers; timer: AudioEngineOptions["timer"]; random: () => number; createVoice: () => Voice }): Sequencer;
  ```

**Behaviour:** all the rules and note data in "Music": the exact chords, bass pattern, melody, instruments, lookahead (25 ms tick, 150 ms ahead), gradual 2 s tempo glide, `final`-mode extras, octave variation for odd passes in bars 5–6, humanise ±8 ms and ±10% velocity. `song.ts` is the flattened sorted list built from compact bar tables (the chords, roots and melody in "Music"), derived in code rather than listing 200+ events by hand.

**Tests (write first):**
- `SONG` is sorted by `beat`, all beats are in `[0, 32)`, every melody note's `beat + length <= 32`, and every melody pitch is within F major (pitch class in {F, G, A, Bb, C, D, E} = {5, 7, 9, 10, 0, 2, 4}) except none are outside, with chromatic notes forbidden.
- Bar 1 melody equals `[69@0, 72@0.5, 77@1, 76@2, 72@2.5, 69@3]` (spot check against the table); bar 8 chord events are C7sus4 at beat 28 then C7 at beat 29; the bass root of bar 6 is 46.
- Counts: exactly 16 kick events (beats 1 and 3 of each bar), 16 brush snare events, 32 off-beat hat events.
- Sequencer with a manual timer and fake context: `start()` then ticks schedule events whose absolute times equal `beat × 60/108` within 1 ms; nothing is scheduled more than 150 ms ahead of `currentTime`; after 32 beats the loop wraps and bar 1 events appear again with a counter of 1.
- `setTempo("final")`: the live bpm moves from 108 to 150 over 2 s (check 50% at 1 s ≈ 129 bpm ± 1, 150 by 2 s) and does not exceed 150; event times after the glide use `60/150` per beat; `final` adds sixteenth hats (event count per loop increases); `setTempo("normal")` returns to 108.
- `stop(600)`: music gain ramps to 0 over 0.6 s, no new events scheduled after the stop call, all sources are stopped and disconnected after `advance(1)`, `isPlaying()` is false; `start()` after `stop()` restarts at bar 1.
- `start()` twice does not double-schedule (event count equals a single start's).
- Engine integration: `startMusic()` before unlock creates nothing and then plays after `unlock()`; `stopMusic()` before unlock cancels that pending start; `dispose()` stops the sequencer and clears its timer.

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/audio` passes with no warnings; one commit of those files.

### Task 7: Event mapping and visibility handling

**Difficulty:** easy. A pure function with a table of cases, plus a small listener helper.
**Milestone:** 6.5
**Depends on:** Task 1 (the types and `playEvent`). Independent of Tasks 2–6.
**Files:**
- Create `apps/web/src/audio/events.ts`, `apps/web/src/audio/events.test.ts`, `apps/web/src/audio/visibility.ts`, `apps/web/src/audio/visibility.test.ts`
- Edit `apps/web/src/audio/engine.ts` only to make `playEvent` call `mapEvent` (it may be a stub from Task 1) and `apps/web/src/audio/index.ts` to export both.

**Interfaces:**
- Consumes: `GameEvent` from `@kc/shared`; `SoundCue`, `EventContext`, `AudioEngine` types.
- Produces: `mapEvent`, `attachVisibilityHandling` exactly as in "Public API".

**Behaviour:** `mapEvent` is a `switch` on `event.e` with a `never`-typed default so adding a `GameEvent` kind breaks compilation. Rules:

| Event | Cues |
|---|---|
| `orderNew` | `orderNew` |
| `orderServed` | `serve`, and `success` with `pitch: 1.122` if `combo >= 3` (otherwise no pitch option) |
| `orderExpired` | `expired` |
| `dishRejected` | `reject` for the local slot only; nothing for other slots |
| `chopDone` | `chopDone` |
| `cookDone` | `cookDone` |
| `washDone` | `washDone` |
| `burnWarning` | `burnWarning` |
| `burnt` | `burnt` |
| `fireStart` | `fireStart` |
| `fireOut` | `fireOut` |
| `pickup`, `place`, `throw`, `catch`, `trash` | the same-named cue; for another slot `options: { gain: 0.5 }`, for the local slot no options |
| `interactRejected` | `reject` (the server only sends this to the player who tried) |
| `countdown` n 3, 2, 1 | `countdownTick`; n 0: `countdownGo` |
| `playerLeft` | `playerLeft` |
| `playerBack` | `playerBack` |

`attachVisibilityHandling`: on a `visibilitychange` event, if `target.visibilityState === "hidden"` call `engine.suspend()`, otherwise `engine.resume()`; return a remover that calls `removeEventListener` with the same handler.

**Tests (write first):**
- A table test with one case per row above (example payloads for each), asserting the exact cue lists.
- Coverage test: an array of one example event per `GameEvent["e"]` literal, typed `satisfies Record<GameEvent["e"], GameEvent>`, so a missing kind fails to compile; `mapEvent` returns an array for each (no throw), and at least one cue for every kind except possibly none for `dishRejected` of another slot.
- `orderServed` with combo 1 has no `success` pitch option; combo 3 and 4 have `pitch: 1.122`; combo 2 has none.
- `pickup` from another slot has gain 0.5; the local slot has `options === undefined`.
- Every returned cue's `name` is a member of `OneShotName` (checked against `Object.keys(SOUND_LEVELS)`).
- `playEvent` on an engine with a spy `play` calls `play` once per cue with the right options; a locked engine plays nothing and does not throw.
- Visibility: a fake target records listeners; dispatching `visibilitychange` with state `"hidden"` calls `suspend` once, with `"visible"` calls `resume` once; the returned remover removes the same function; after removal events do nothing.

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/audio/events.test.ts apps/web/src/audio/visibility.test.ts` passes, the whole audio suite and `pnpm --filter @kc/web typecheck` are clean; one commit of those files.

### Task 8: Dev sound board

**Difficulty:** easy. A plain-DOM button list over the existing API.
**Milestone:** 6.5
**Depends on:** Tasks 1 to 7.
**Files:**
- Create `apps/web/src/audio/sound-board.ts`, `apps/web/src/audio/sound-board.test.ts`
- ~~Edit `apps/web/src/audio/index.ts` to export `mountSoundBoard`~~ (as built, Milestone 6: not done; the page must not ship in any build and the re-export had no consumer, so the dev screen imports `audio/sound-board` directly)

**Interfaces:**
- Consumes: `AudioEngine`, `OneShotName`, `LoopName`, `SOUND_LEVELS` (for the list of one-shots), `mapEvent`.
- Produces: `mountSoundBoard` as in "Public API", plus the pure `buildSoundBoardModel(engine)` returning the list of `{ group, label, action }` entries the DOM layer renders. The `/dev/sound` page that mounts it belongs to the web track (see "Needs from other tracks"); this task does not create it.

**Behaviour:** `mountSoundBoard(root, engine)` clears nothing outside `root` and builds, with `document.createElement` through `root.ownerDocument`: (1) a heading and a "Start audio" button that calls `engine.unlock()`; (2) three range inputs (0–1, step 0.01) for master, music and SFX that call `engine.setVolumes`; (3) one button per one-shot name, in the groups used by the "Sound design" table, each calling `engine.play(name)`, plus "Spam x10 (50 ms apart)" for `footstep`, `chop` and `pickup` to check variation and rate limiting; (4) one toggle button per loop name, using key `board:<name>`, calling `startLoop`/`stopLoop` and showing on/off; also a "start three boils" button using keys `board:boil:1..3`; (5) Music: Start, Stop, "Normal tempo", "Final tempo (last 30 s)"; (6) a "Play event" dropdown of sample `GameEvent`s using `mapEvent` and `engine.playEvent`; (7) a state line showing `engine.state` and `activeLoopKeys()`, refreshed every 500 ms by a timer that the returned cleanup clears. Cleanup also stops all loops and the music and removes the DOM it created. No global stylesheet: small inline styles only.

**Tests (write first; the web tests run in jsdom, so `document` is available: mount into a `document.createElement("div")`, and test the model through `buildSoundBoardModel(engine)`):**
- The model contains exactly one entry for every `OneShotName` (compare with `Object.keys(SOUND_LEVELS)`), one toggle per `LoopName`, music start, stop and both tempos.
- Calling an entry's action calls the matching engine method (spy engine): `play` with the name, `startLoop(name, "board:<name>")`, `startMusic`, `setMusicTempo("final")`.
- The loop toggle's second call calls `stopLoop` with the same key.
- `mountSoundBoard` on a jsdom `div` creates the "Start audio" button and one button per one-shot inside `root` only; the cleanup it returns stops loops and music, clears the refresh timer (fake timers) and leaves `root` empty.

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/audio/sound-board.test.ts` passes. Manual check, by the web track once its `/dev/sound` page exists: open `/dev/sound`, press "Start audio", and listen to every button; the check is recorded in the PR or commit message, not in this plan. One commit of those files.

## Execution order and parallelism

Task 1 first. Then Tasks 2 and 7 can run in parallel; Tasks 3, 4 and 6 depend only on Tasks 1–2; Task 5 needs Task 4's `levels.ts` (so run 4 before 5); Task 8 is last. Tasks 2–6 each add a line to `registry.ts`, so run them one after another in a single track, or accept trivial merge fixes if the orchestrator runs them concurrently.

## Spec problems and gaps noticed

- `game-design.md` §12 lists sounds but §3 and the protocol give no events for cooking, fire or spraying *state*: only `cookDone`, `fireStart`/`fireOut` and nothing for "the extinguisher is spraying", so loops must be derived from snapshots by the web track. No `GameEvent` exists for dash, footsteps, chop hits, match start, match end, or the 30-second mark; the web track must derive them (spelled out under "How the web track should call it").
- `cookDone`, `burnWarning` and `burnt` carry only an `itemId`, not a station, so the audio cannot be positioned and the web track needs a lookup if it wants positional pan.
- `countdown` `n: 0` is undefined in the docs (assumed to be "GO").
- The design says the burn warning is "a warning beep" (singular) and the event fires once; this plan plays a three-beep pattern per event. If the server re-sends `burnWarning` periodically, the 250 ms rate limit keeps it from stacking.
- Volume persistence: `database-schema.md` stores `{ master, music, sfx }` with defaults 0.8/0.6/0.9, which this plan's `Volumes` matches; nothing in the protocol or API plans says how the client loads them, so the web track must call `setVolumes` after login.
- `catch`, `throw`, `trash`, `orderNew`, `reject`, `playerLeft` and `playerBack` are not in the §12 list but are events the game emits; this plan adds small sounds for them.
