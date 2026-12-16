import { create, type StoreApi, type UseBoundStore } from "zustand";
import type { OrderView } from "../game/entityView";
import type { MatchResult, MatchSaved } from "../net/protocol";

export type HudConnection = "good" | "lagging" | "lost";

/** "none": no match runtime yet; otherwise the runtime's phase. */
export type HudPhase = "none" | "countdown" | "playing" | "ended";

/**
 * What the match HUD shows. Written by the match runtime (only the fields that changed) and the
 * match controller; read by the HUD, the results screen and the debug hook.
 */
export interface HudState {
  phase: HudPhase;
  /** 3, 2, 1, then 0 ("COOK!") for 800 ms; null otherwise. */
  countdown: 3 | 2 | 1 | 0 | null;
  score: number;
  combo: number;
  /** Whole seconds left, rounded up. */
  timerSeconds: number;
  orders: readonly OrderView[];
  connection: HudConnection;
  result: MatchResult | null;
  saved: MatchSaved | null;
  /** The in-match settings overlay is open: the sampler sends zero inputs. */
  overlayOpen: boolean;
  /** A key-binding capture is running: the sampler sends zero inputs. */
  captureActive: boolean;
  set(p: Partial<Omit<HudState, "set" | "reset">>): void;
  reset(): void;
}

type HudData = Omit<HudState, "set" | "reset">;

const NO_ORDERS: readonly OrderView[] = Object.freeze([]);

const INITIAL: Readonly<HudData> = Object.freeze({
  phase: "none",
  countdown: null,
  score: 0,
  combo: 1,
  timerSeconds: 0,
  orders: NO_ORDERS,
  connection: "good",
  result: null,
  saved: null,
  overlayOpen: false,
  captureActive: false,
});

export const useMatchHud: UseBoundStore<StoreApi<HudState>> = create<HudState>()((set) => ({
  ...INITIAL,
  set: (p) => set(p),
  reset: () => set({ ...INITIAL }),
}));
