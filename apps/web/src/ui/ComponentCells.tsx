import { Fragment, type CSSProperties, type ReactNode } from "react";
import { useT } from "../i18n/useT";
import styles from "./ComponentCells.module.css";
import { cx } from "./cx";
import { componentRow, ticketRow } from "./hudLayout";
import { StepArrow, StepIcon, type Step } from "./stepIcons";

export interface ComponentCell {
  key: string;
  ingredientId: string;
  /** The raw thing, as it lies in its crate. Its accessible name must say what `name` and `steps` say. */
  icon: ReactNode;
  /** What the recipe asks for. */
  state: "raw" | "chopped" | "cooked";
  method: "boil" | "fry" | "grill" | "steam" | null;
  /** What to do with it, in order; empty when it is used as it is. */
  todo: readonly Step[];
  /** The hover tooltip: the ingredient (and what it becomes) and how to prepare it. */
  name?: string;
  steps?: string;
}

/** A length of the row, which is drawn at 16 px to the unit: 1rem in the menus, 16 px in the HUD. */
const units = (px: number) => `calc(${px} / 16 * var(--kc-unit))`;

/**
 * The ingredients of a dish: what to fetch, large, on a jade well, and under it what to do with it.
 * Who reads the pictures or the steps aloud already (the card's own label, a picture's name) hides
 * the other here, so that nothing is said twice. `ticket` draws them for the paper of the order card:
 * pale wells over dark strips of steps.
 */
export function ComponentCells({
  components,
  picturesHidden = false,
  stepsHidden = false,
  tooltip = false,
  ticket = false,
  className,
}: {
  components: readonly ComponentCell[];
  picturesHidden?: boolean;
  stepsHidden?: boolean;
  tooltip?: boolean;
  ticket?: boolean;
  className?: string;
}) {
  const t = useT();
  const row = (ticket ? ticketRow : componentRow)(components.length);
  return (
    <ul
      className={cx(styles.cells, ticket && styles.ticket, className)}
      style={
        {
          "--cell": units(row.cell),
          "--cell-gap": units(row.gap),
          "--glyph": units(row.glyph),
        } as CSSProperties
      }
    >
      {components.map((c, i) => (
        <li
          key={c.key}
          className={cx(styles.cell, tooltip && styles.pointed)}
          style={{ "--cell-index": i } as CSSProperties}
          data-state={c.state}
          data-ingredient={c.ingredientId}
        >
          <span className={styles.picture} aria-hidden={picturesHidden || undefined}>
            {c.icon}
          </span>
          <span className={styles.steps} aria-hidden={stepsHidden || undefined}>
            {c.state === "cooked" ? (
              <span
                className="kc-visually-hidden"
                role="img"
                aria-label={t("stateAdj.cooked")}
                title={t("stateAdj.cooked")}
              />
            ) : null}
            {c.todo.map((step, n) => (
              <Fragment key={step}>
                {n > 0 ? <StepArrow className={styles.arrow} /> : null}
                <StepIcon
                  step={step}
                  // Before cooking the chop goes without a name: the last step is what the dish asks for.
                  title={
                    step !== "chop"
                      ? t(`method.${step}`)
                      : c.state === "chopped"
                        ? t("stateAdj.chopped")
                        : undefined
                  }
                />
              </Fragment>
            ))}
          </span>
          {tooltip && (c.name || c.steps) ? (
            // For the pointer only: the picture's own name already says all of this.
            <span className={styles.tooltip} aria-hidden="true">
              {c.name ? <span className={styles.tooltipName}>{c.name}</span> : null}
              {c.steps ? <span className={styles.tooltipStep}>{c.steps}</span> : null}
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
