import type { Prompt, Target } from "@kc/game-core";
import { create, type StoreApi, type UseBoundStore } from "zustand";

export interface TargetState {
  /** What E and Space would do for the local chef now; null outside play or without a chef. */
  prompt: Prompt | null;
  /** A no-op when target, interact kind, prep and subject are unchanged (no notification). */
  set(p: Prompt | null): void;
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

/** The local chef's action prompt, written by the scene when it changes and read by the labels. */
export const useTargetStore: UseBoundStore<StoreApi<TargetState>> = create<TargetState>()(
  (set, get) => ({
    prompt: null,
    set: (p) => {
      if (samePrompt(get().prompt, p)) return;
      set({ prompt: p });
    },
  }),
);
