// Match builders for game-core tests. Deterministic and built on the fixtures; the caller must
// have installed the fixture content (useFixtureContent()) because the fixture menus name fixture
// recipes. Never imported by non-test source.
import type { LevelDef } from "@kc/game-content";
import type { InputMsg } from "@kc/shared";
import { createMatch, getPlayer, type MatchState, type Slot } from "../match";
import { countRngDraws } from "./digest";
import { LEVEL_KITCHEN } from "./fixtures";

/**
 * A fresh match at tick 0 (countdown). Defaults: LEVEL_KITCHEN, slots [0, 1], seed 1, matchId
 * "test-match". Each player is { slot, userId "u<slot>", chefId "tomato", displayName "P<slot>" }.
 * Its rng draws are counted (countRngDraws), so the digest sees them.
 */
export function newMatch(opts?: { level?: LevelDef; slots?: Slot[]; seed?: number }): MatchState {
  const slots = opts?.slots ?? [0, 1];
  const state = createMatch({
    matchId: "test-match",
    level: opts?.level ?? LEVEL_KITCHEN,
    players: slots.map((slot) => ({
      slot,
      userId: `u${slot}`,
      chefId: "tomato",
      displayName: `P${slot}`,
    })),
    seed: opts?.seed ?? 1,
  });
  countRngDraws(state);
  return state;
}

/** Puts the chef of `slot` at (x, y) with the given facing, at rest: v = 0, dash fields 0. Throws for an unknown slot. */
export function placeChef(
  state: MatchState,
  slot: Slot,
  x: number,
  y: number,
  facing: number,
): void {
  const p = getPlayer(state, slot);
  if (p === null) throw new Error(`placeChef: no player in slot ${slot}`);
  p.body.x = x;
  p.body.y = y;
  p.body.vx = 0;
  p.body.vy = 0;
  p.body.facing = facing;
  p.body.dashTicks = 0;
  p.body.dashCooldownTicks = 0;
}

/** An input message: { seq, mx: 0, my: 0, prep: false, ...fields }. */
export function input(seq: number, fields?: Partial<Omit<InputMsg, "seq">>): InputMsg {
  return { seq, mx: 0, my: 0, prep: false, ...fields };
}
