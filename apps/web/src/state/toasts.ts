import { create } from "zustand";
import { useMatchHud, type HudPhase } from "./matchHud";

export interface ToastItem {
  id: number;
  variant: "info" | "success" | "warning" | "error";
  text: string;
  /** What the news is about: only the newest toast about one thing is kept. */
  about?: string;
}

/** How much a kind of news matters: in a match the highest is shown first. */
export const TOAST_RANK = { info: 0, success: 0, warning: 1, error: 2 } as const;

const MAX_KEPT = 3;
/** A match shows one at a time and the others wait, so more of them may. */
const MAX_IN_MATCH = 8;

/** Whether a match runs: its toasts are shown one after the other. */
export const matchRuns = ({ phase }: { phase: HudPhase }): boolean =>
  phase === "countdown" || phase === "playing";

/** Over the limit the oldest of the least important goes first. */
function kept(items: ToastItem[]): ToastItem[] {
  if (items.length <= (matchRuns(useMatchHud.getState()) ? MAX_IN_MATCH : MAX_KEPT)) return items;
  const least = Math.min(...items.map((i) => TOAST_RANK[i.variant]));
  const gone = items.find((i) => TOAST_RANK[i.variant] === least);
  return items.filter((i) => i !== gone);
}

interface ToastState {
  items: ToastItem[];
  push(variant: ToastItem["variant"], text: string, about?: string): number;
  dismiss(id: number): void;
}

let nextId = 1;

/** The toast queue. */
export const useToasts = create<ToastState>()((set) => ({
  items: [],
  push: (variant, text, about) => {
    const id = nextId++;
    set((s) => {
      // Older news of the same thing is no longer true: a toast still waiting for its turn must not
      // be shown after the newer one.
      const others = about === undefined ? s.items : s.items.filter((t) => t.about !== about);
      return { items: kept([...others, { id, variant, text, about }]) };
    });
    return id;
  },
  dismiss: (id) => set((s) => ({ items: s.items.filter((t) => t.id !== id) })),
}));
