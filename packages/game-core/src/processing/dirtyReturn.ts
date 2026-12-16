import type { ContainerKind } from "@kc/game-content";
import { ticks, tuning } from "../content";
import type { MatchState } from "../match";

/** After a serve: one dirty container reaches the dirty return dirtyReturnSeconds later. */
export function scheduleDirtyReturn(state: MatchState, kind: ContainerKind): void {
  state.pendingReturns.push({ kind, atTick: state.tick + ticks(tuning().dirtyReturnSeconds) });
}
