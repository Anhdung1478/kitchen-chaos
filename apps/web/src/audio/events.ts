import type { GameEvent } from "@kc/shared";
import type { EventContext, SoundCue } from "./types";

/** Gain of another chef's handling sounds, relative to the local player's. */
const OTHER_SLOT_GAIN = 0.5;
/** A combo of this many or more adds the success chime. */
const SUCCESS_COMBO = 3;
/** Two semitones up (2^(2/12)). */
const SUCCESS_PITCH = 1.122;

function validSlot(slot: number): boolean {
  return Number.isInteger(slot) && slot >= 0;
}

function validId(id: number): boolean {
  return Number.isInteger(id) && id >= 0;
}

/** A chef's own sound: full for the local player, half gain for anybody else. */
function handling(
  name: "pickup" | "place" | "throw" | "catch" | "trash" | "chefBack",
  slot: number,
  context: EventContext,
): SoundCue[] {
  if (!validSlot(slot)) return [];
  return slot === context.localSlot ? [{ name }] : [{ name, options: { gain: OTHER_SLOT_GAIN } }];
}

function one(name: SoundCue["name"], ...ids: number[]): SoundCue[] {
  return ids.every(validId) ? [{ name }] : [];
}

/**
 * Pure: the sounds one game event makes on this computer. Gains are relative factors (the engine
 * multiplies in the sound's own level). A malformed slot, id or countdown number gives no cue.
 */
export function mapEvent(event: GameEvent, context: EventContext): SoundCue[] {
  switch (event.e) {
    case "orderNew":
      return [{ name: "orderNew" }];
    case "orderServed": {
      const cues: SoundCue[] = [{ name: "serve" }];
      if (event.combo >= SUCCESS_COMBO)
        cues.push({ name: "success", options: { pitch: SUCCESS_PITCH } });
      return cues;
    }
    case "orderExpired":
      return [{ name: "expired" }];
    case "dishRejected":
      return event.slot === context.localSlot && validSlot(event.slot) ? [{ name: "reject" }] : [];
    case "chopDone":
      return one("chopDone", event.itemId);
    case "cookDone":
      return one("cookDone", event.itemId);
    case "washDone":
      return one("washDone", event.stationId);
    case "burnWarning":
      return one("burnWarning", event.itemId);
    case "burnt":
      return one("burnt", event.itemId);
    case "fireStart":
      return one("fireStart", event.stationId);
    case "fireOut":
      return one("fireOut", event.stationId);
    case "pickup":
    case "place":
    case "throw":
    case "catch":
    case "trash":
      return handling(event.e, event.slot, context);
    case "interactRejected":
      return [{ name: "reject" }];
    case "countdown":
      if (event.n === 0) return [{ name: "countdownGo" }];
      return event.n >= 1 && event.n <= 3 ? [{ name: "countdownTick" }] : [];
    case "playerLeft":
      return validSlot(event.slot) ? [{ name: "playerLeft" }] : [];
    case "playerBack":
      return validSlot(event.slot) ? [{ name: "playerBack" }] : [];
    case "knockedOut":
      return validSlot(event.slot) ? [{ name: "knockout" }] : [];
    case "chefBack":
      return handling(event.e, event.slot, context);
    case "rumble":
      return [{ name: "rumble" }];
    case "emberLanded":
      // The tile the ember hit: only checked to be a real one, the sound has no position.
      return one("emberLand", event.x, event.y);
    case "floorFireOut":
      return one("fireOut", event.x, event.y);
    default: {
      // Compile-time exhaustiveness: a new GameEvent kind makes this assignment fail. At run time an
      // unknown kind (a newer server) makes no sound.
      const unmapped: never = event;
      void unmapped;
      return [];
    }
  }
}
