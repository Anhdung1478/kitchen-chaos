// Sounds no server event announces (track-audio.md "How the web track should call it"): footsteps,
// dash, chop hits and the extinguisher loop from the chefs' flags, and the 30-seconds-left tempo
// change and hurry cue from the time left. Pure: the caller passes the time and plays what comes out. Cooking and
// fire loops are derived elsewhere (from snapshots) and do not pass through here.
import { PLAYER_FLAG } from "../net/protocol";
import type { LoopName, OneShotName, PlayOptions } from "./audioBridge";
import { isOut } from "./coreAdapter";

export interface DerivedSoundInput {
  nowMs: number;
  mySlot: number;
  chefs: readonly { slot: number; flags: number }[];
  /** A message sent this frame had `dash`. */
  localDashSent: boolean;
  /** Seconds. */
  timeLeft: number;
  playing: boolean;
}

export interface DerivedSounds {
  oneShots: { name: OneShotName; options?: PlayOptions }[];
  loopsOn: { key: string; name: LoopName }[];
  loopsOff: string[];
  /** The 30-seconds-left warning: switch the music to its final tempo (once per match). */
  finalTempo: boolean;
}

/** Milliseconds between footsteps while a chef moves. */
export const FOOTSTEP_INTERVAL_MS = 280;
/** Milliseconds between chop hits while a chef chops. */
export const CHOP_INTERVAL_MS = 330;
/** Time left (s) at which the music switches to its final tempo. */
export const FINAL_TEMPO_AT_SECONDS = 30;
/** Gain of another chef's footsteps, dashes and chops. */
export const OTHER_CHEF_GAIN = 0.4;

interface ChefSoundState {
  /** Next footstep due while moving; null while not moving. */
  nextStepMs: number | null;
  nextChopMs: number | null;
  dashing: boolean;
  spraying: boolean;
}

function sprayKey(slot: number): string {
  return `spray:${slot}`;
}

/**
 * A repeating sound while a flag is set: due at once on the rising edge, then every `interval`.
 * After a gap longer than one interval (a stalled frame loop) it plays once, not a burst.
 */
function cadence(next: number | null, on: boolean, now: number, interval: number) {
  if (!on) return { play: false, next: null };
  if (next === null || now >= next) {
    let following = (next ?? now) + interval;
    if (following <= now) following = now + interval;
    return { play: true, next: following };
  }
  return { play: false, next };
}

function isMyChefOut(input: DerivedSoundInput): boolean {
  for (const chef of input.chefs) if (chef.slot === input.mySlot) return isOut(chef);
  return false;
}

export class SoundDeriver {
  private readonly chefs = new Map<number, ChefSoundState>();
  private tempoDone = false;
  /** The running match has been seen with more time than that: the mark can still be crossed. */
  private sawEarlier = false;

  update(input: DerivedSoundInput): DerivedSounds {
    const out: DerivedSounds = { oneShots: [], loopsOn: [], loopsOff: [], finalTempo: false };
    const now = input.nowMs;
    if (input.localDashSent && !isMyChefOut(input)) out.oneShots.push({ name: "dash" });

    const seen = new Set<number>();
    for (const chef of input.chefs) {
      if (isOut(chef)) continue; // it does nothing, whatever keys are held
      seen.add(chef.slot);
      let st = this.chefs.get(chef.slot);
      if (st === undefined) {
        st = { nextStepMs: null, nextChopMs: null, dashing: false, spraying: false };
        this.chefs.set(chef.slot, st);
      }
      const mine = chef.slot === input.mySlot;
      const gain = mine ? 1 : OTHER_CHEF_GAIN;

      const step = cadence(
        st.nextStepMs,
        (chef.flags & PLAYER_FLAG.moving) !== 0,
        now,
        FOOTSTEP_INTERVAL_MS,
      );
      st.nextStepMs = step.next;
      if (step.play) out.oneShots.push({ name: "footstep", options: { gain } });

      const chop = cadence(
        st.nextChopMs,
        (chef.flags & PLAYER_FLAG.chopping) !== 0,
        now,
        CHOP_INTERVAL_MS,
      );
      st.nextChopMs = chop.next;
      if (chop.play) out.oneShots.push({ name: "chop", options: { gain } });

      // My own dash sounds when it is sent, not when the server confirms it.
      const dashing = (chef.flags & PLAYER_FLAG.dashing) !== 0;
      if (dashing && !st.dashing && !mine) out.oneShots.push({ name: "dash", options: { gain } });
      st.dashing = dashing;

      const spraying = (chef.flags & PLAYER_FLAG.spraying) !== 0;
      if (spraying && !st.spraying)
        out.loopsOn.push({ key: sprayKey(chef.slot), name: "extinguisher" });
      if (!spraying && st.spraying) out.loopsOff.push(sprayKey(chef.slot));
      st.spraying = spraying;
    }
    for (const [slot, st] of this.chefs) {
      if (seen.has(slot)) continue;
      if (st.spraying) out.loopsOff.push(sprayKey(slot));
      this.chefs.delete(slot);
    }

    if (input.playing && input.timeLeft > FINAL_TEMPO_AT_SECONDS) {
      this.sawEarlier = true;
    } else if (input.playing && !this.tempoDone) {
      this.tempoDone = true;
      out.finalTempo = true;
      // Only for who was here before the mark: a late join or a rejoin after it is not told to hurry.
      if (this.sawEarlier) out.oneShots.push({ name: "hurry" });
    }
    return out;
  }

  /** The final tempo is already set (a late join): finalTempo will not be given again. */
  markFinalTempoDone(): void {
    this.tempoDone = true;
  }

  reset(): void {
    this.chefs.clear();
    this.tempoDone = false;
    this.sawEarlier = false;
  }
}
