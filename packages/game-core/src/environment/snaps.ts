// The environment's wire form (contracts §3.11, §4.1): one EnvSnap per mechanic, in level order.
import type { EnvSnap } from "@kc/shared";
import type { MatchState } from "../match";

export function envSnaps(state: MatchState): EnvSnap[] {
  return state.env.map((e) => ({ id: e.id, phase: e.phase, since: e.sinceTick }));
}
