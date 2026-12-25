import type { FlightEnd, Prompt, Target } from "@kc/game-core";
import { create, type StoreApi, type UseBoundStore } from "zustand";

export interface TargetState {
  /** What E and Space would do for the local chef now; null outside play or without a chef. */
  prompt: Prompt | null;
  /** A no-op when target, interact kind, prep and subject are unchanged (no notification). */
  set(p: Prompt | null): void;
  /** Who or what would take a throw made now, or "miss"; null when there is nothing to throw. */
  throwAim: FlightEnd | null;
  /** A no-op when the aim is unchanged (no notification). */
  aim(a: FlightEnd | null): void;
}

function sameTarget(a: Target | null, b: Target | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.kind === "station") return b.kind === "station" && a.stationId === b.stationId;
  return b.kind === "floorItem" && a.itemId === b.itemId;
}

function samePrompt(a: Prompt | null, b: Prompt | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    sameTarget(a.target, b.target) &&
    a.interact.kind === b.interact.kind &&
    a.prep === b.prep &&
    a.subject === b.subject
  );
}

function sameAim(a: FlightEnd | null, b: FlightEnd | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.by === "chef") return b.by === "chef" && a.slot === b.slot;
  if (a.by === "station") return b.by === "station" && a.stationId === b.stationId;
  return b.by === "miss";
}

/** The local chef's action prompt and throw, written by the scene when it changes and read by the labels. */
export const useTargetStore: UseBoundStore<StoreApi<TargetState>> = create<TargetState>()(
  (set, get) => ({
    prompt: null,
    set: (p) => {
      if (samePrompt(get().prompt, p)) return;
      set({ prompt: p });
    },
    throwAim: null,
    aim: (a) => {
      if (sameAim(get().throwAim, a)) return;
      set({ throwAim: a });
    },
  }),
);
