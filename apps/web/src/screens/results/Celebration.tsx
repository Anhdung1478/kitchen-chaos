import type { CSSProperties } from "react";
import type { MatchResult } from "../../net/protocol";
import { ChefPortrait } from "../../ui";
import { cx } from "../../ui/cx";
import { SLOT_COLOR_NAMES } from "../../ui/theme";
import styles from "./Celebration.module.css";

type Player = MatchResult["players"][number];

/** The team as it stands over the card: by slot, with the player who is looking in the middle. */
export function lineUp(players: readonly Player[], me: string | undefined): Player[] {
  const inOrder = [...players].sort((a, b) => a.slot - b.slot);
  const mine = inOrder.find((p) => p.userId === me);
  if (mine === undefined) return inOrder;
  const others = inOrder.filter((p) => p !== mine);
  const left = Math.floor(others.length / 2);
  return [...others.slice(0, left), mine, ...others.slice(left)];
}

/** The chefs who cooked, half over the top edge of the card. Their names are in the team's table. */
export function TeamPortraits({
  players,
  me,
  won,
  hopping,
}: {
  players: readonly Player[];
  me: string | undefined;
  won: boolean;
  /** They hop for joy, one after the other. */
  hopping: boolean;
}) {
  return (
    <div
      className={cx(styles.team, hopping && styles.hopping)}
      data-testid="results-chefs"
      data-won={won}
      aria-hidden="true"
    >
      {lineUp(players, me).map((p, i) => {
        const mine = p.userId === me;
        return (
          <span
            key={p.userId}
            className={cx(styles.chef, mine && styles.mine)}
            style={
              {
                "--chef": i,
                "--slot": `var(--kc-slot-${SLOT_COLOR_NAMES[p.slot]})`,
              } as CSSProperties
            }
          >
            <ChefPortrait chefId={p.chefId} size={mine ? 84 : 72} className={styles.portrait} />
          </span>
        );
      })}
    </div>
  );
}

const PIECES = 24;
/** From the first piece leaving the top of the card to the last one gone. */
export const PAPER_MS = 1600;
const FALL_MS = 1050;

/** A spread that looks thrown but is the same each time: `step` and `of` share no divisor. */
const spread = (i: number, step: number, of: number) => ((i * step) % of) / (of - 1);

/** Cut paper falling down the card. For the eye only; nothing of it can be pressed. */
export function Paper() {
  return (
    <div className={styles.paper} data-testid="results-paper" aria-hidden="true">
      {Array.from({ length: PIECES }, (_, i) => {
        const fall = FALL_MS - 200 * spread(i, 7, PIECES);
        return (
          <i
            key={i}
            style={
              {
                left: `${2 + 95 * spread(i, 11, PIECES)}%`,
                "--late": `${Math.round((PAPER_MS - fall) * spread(i, 5, PIECES))}ms`,
                "--fall": `${Math.round(fall)}ms`,
                "--sway": `${(i % 2 === 0 ? 1 : -1) * (0.75 + spread(i, 13, PIECES))}rem`,
                "--spin": `${(i % 2 === 0 ? 1 : -1) * (200 + 260 * spread(i, 17, PIECES))}deg`,
              } as CSSProperties
            }
          >
            <b />
          </i>
        );
      })}
    </div>
  );
}
