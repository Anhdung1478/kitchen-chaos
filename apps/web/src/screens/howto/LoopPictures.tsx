import { getRecipe, TUNING } from "@kc/game-content";
import type { ReactNode } from "react";
import { cx } from "../../ui/cx";
import { ModelIcon } from "../../ui/ModelIcon";
import { StepIcon } from "../../ui/stepIcons";
import styles from "./LoopPictures.module.css";

export type LoopStep = "prep" | "cook" | "plate" | "serve" | "wash";

/** A picture of the food sheet; a soft round stands in until the sheet has loaded. */
function Food({ model, big = false }: { model: string; big?: boolean }) {
  return (
    <span className={cx(styles.food, big && styles.dish)} data-picture={model}>
      <ModelIcon modelKey={model} alt="" fallback={<span className={styles.waiting} />} />
    </span>
  );
}

/* Line drawings in a 24x24 box, in `currentColor`. */
const LINE_SHAPES = {
  // The serving window: an awning over a hatch, its ledge, and the bell on it.
  window: (
    <>
      <path d="M3 3h18l1 4a2.5 2.5 0 0 1-5 0a2.5 2.5 0 0 1-5 0a2.5 2.5 0 0 1-5 0a2.5 2.5 0 0 1-5 0z" />
      <path d="M4 11v9M20 11v9M2 20h20M8 17a4 4 0 0 1 8 0zM12 13v-1" />
    </>
  ),
  // The sink: a tap over a basin of water.
  sink: (
    <>
      <path d="M19 14V4.5a2 2 0 0 0-2-2h-6a2 2 0 0 0-2 2V6" />
      <path d="M9 9v.5M9 12v.5" strokeWidth="2.4" />
      <path d="M2 14h20M4 14v2a5 5 0 0 0 5 5h6a5 5 0 0 0 5-5v-2" />
    </>
  ),
  // A plate from above with what is left of a meal on it.
  dirtyPlate: (
    <>
      <circle cx="12" cy="12" r="10" />
      <circle cx="12" cy="12" r="6.5" />
      {/* A smear of sauce off to one side, and crumbs that lie as they fell. */}
      <path d="M7.5 13q1-2.5 3-1t3.5 2.500" strokeWidth="1.4" />
      <path
        className={styles.crumb}
        d="M13 7.500l3 .800l-2.200 2zM16 11.500l1.800 1.700l-2.300.6zM8.500 15.500l2.400.600l-1.500 1.700zM7 8l1.600-.600l.2 1.800z"
      />
    </>
  ),
  // The rack beside the sink: the washed plate stands in it, and it shines.
  rack: (
    <>
      <path d="M12 2.5A8 8 0 1 0 18.500 8.500" />
      <circle cx="11" cy="10.500" r="4.500" />
      <path d="M1.500 22h19M4 22v-5M18 22v-5" />
      <path className={styles.sparkle} d="M19 0q.7 4.3 5 5q-4.3.7-5 5q-.7-4.3-5-5q4.3-.7 5-5z" />
    </>
  ),
} satisfies Record<string, ReactNode>;

function Glyph({ name }: { name: keyof typeof LINE_SHAPES }) {
  return (
    <svg
      className={name === "dirtyPlate" || name === "rack" ? styles.plate : styles.glyph}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
      data-glyph={name}
    >
      {LINE_SHAPES[name]}
    </svg>
  );
}

function Arrow() {
  return (
    <svg className={styles.arrow} viewBox="0 0 14 14" fill="none" focusable="false">
      <path
        d="M1.5 7h10M7 2.5L11.500 7L7 11.500"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const PORK = "ingredient:pork";
const RECIPE = "banh-mi-pork";
const DISH = `dish:${RECIPE}`;
/** What the dish scores when served at once, before any combo: its own points and the top tip. */
const SERVED_SCORE = getRecipe(RECIPE).baseScore + TUNING.tipHigh;

/** Pork and bread followed from crate to window, and the plate washed and onto the rack. */
const ROWS: Record<LoopStep, ReactNode> = {
  prep: (
    <>
      <Food model={`${PORK}:raw`} />
      <Arrow />
      <StepIcon step="chop" />
      <Arrow />
      <Food model={`${PORK}:chopped`} />
    </>
  ),
  cook: (
    <>
      <Food model={`${PORK}:chopped`} />
      <Arrow />
      <StepIcon step="grill" />
      <Arrow />
      <Food model={`${PORK}:cooked:grill`} />
    </>
  ),
  plate: (
    <>
      <Food model="ingredient:bread:cooked:grill" />
      <span className={styles.plus}>+</span>
      <Food model={`${PORK}:cooked:grill`} />
      <Arrow />
      <Food model={DISH} big />
    </>
  ),
  serve: (
    <>
      <Food model={DISH} big />
      <Arrow />
      <Glyph name="window" />
      <Arrow />
      <span className={styles.score}>+{SERVED_SCORE}</span>
    </>
  ),
  wash: (
    <>
      <Glyph name="dirtyPlate" />
      <Arrow />
      <Glyph name="sink" />
      <Arrow />
      <Glyph name="rack" />
    </>
  ),
};

/** One step of the cooking loop in pictures. The words under it say the same, so it is not read out. */
export function LoopPictures({ step }: { step: LoopStep }) {
  return (
    <div className={styles.row} aria-hidden="true" data-testid={`howto-pictures-${step}`}>
      {ROWS[step]}
    </div>
  );
}
