// The environment's wire form (contracts §3.11, §4.1): one EnvSnap per mechanic, in level order.
import type { EnvSnap } from "@kc/shared";
import type { MatchState } from "../match";
import { ENV_MECHANICS } from "./mechanics";

export function envSnaps(state: MatchState): EnvSnap[] {
  return state.env.map((env) => ENV_MECHANICS[env.id].toSnap(env));
}
