import type { CSSProperties, ReactNode } from "react";
import styles from "./stepIcons.module.css";

/** The five ways to prepare an ingredient. */
export type Step = "chop" | "boil" | "fry" | "grill" | "steam";

/*
 * Filled silhouettes in a 20x20 box, in `currentColor`: they are read at 16 to 18 px in the middle of
 * a match, where a line drawing is a smudge. Cuts into a silhouette are the dark of the strip.
 */
const STEP_SHAPES: Record<Step, ReactNode> = {
  // A cleaver at work: the tall blade with the hole in its far corner, the handle at the spine. The
  // gap before the handle and the tilt are what tell it from a tag or a flag at 16 px.
  chop: (
    <g transform="rotate(-28 10 10)">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M.6 6.2A1 1 0 0 1 1.6 5.2H11.8V15.6H3.4A2.8 2.8 0 0 1 .6 12.8zM3.5 6.9a1.15 1.15 0 1 0 0 2.3 1.15 1.15 0 0 0 0-2.3z"
      />
      <path stroke="currentColor" strokeWidth="2.9" strokeLinecap="round" d="M14.2 6.7h4.6" />
    </g>
  ),
  // A pot with two curls of steam.
  boil: (
    <>
      <path fill="currentColor" d="M4 9.5h12v4.5a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z" />
      <path
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        d="M1.8 11h2.2M16 11h2.2M7.5 7c-.9-1.1.9-1.8 0-3M12.5 7c-.9-1.1.9-1.8 0-3"
      />
    </>
  ),
  // A pan from above, its handle to the upper right.
  fry: (
    <>
      <circle cx="7.8" cy="12.2" r="5.6" fill="currentColor" />
      <circle cx="7.8" cy="12.2" r="3.2" className={styles.cut} strokeWidth="1.1" />
      <path stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" d="M12 8.2l5.8-5.4" />
    </>
  ),
  // A grate on legs.
  grill: (
    <>
      <rect x="2" y="5" width="16" height="10" rx="2" stroke="currentColor" strokeWidth="1.8" />
      <path
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        d="M6 5.5v9M10 5.5v9M14 5.5v9M4.5 15v2.5M15.5 15v2.5"
      />
    </>
  ),
  // A basket under a domed lid.
  steam: (
    <>
      <path
        fill="currentColor"
        d="M2.5 11.5h15V16a1.2 1.2 0 0 1-1.2 1.2H3.7A1.2 1.2 0 0 1 2.5 16zM4 10.3a6 5 0 0 1 12 0zM10 3a1.3 1.3 0 1 1 0 2.6A1.3 1.3 0 0 1 10 3z"
      />
      <path className={styles.cut} strokeWidth="1" d="M2.5 14.3h15" />
    </>
  ),
};

/** What to do with an ingredient, as large as the font. Decorative unless `title` is given. */
export function StepIcon({ step, title }: { step: Step; title?: string }) {
  return (
    <svg
      className={styles.icon}
      style={{ color: `var(--kc-step-${step})` } as CSSProperties}
      viewBox="0 0 20 20"
      fill="none"
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
      data-step={step}
    >
      {title ? <title>{title}</title> : null}
      {STEP_SHAPES[step]}
    </svg>
  );
}

/** Between two steps: first this, then that. */
export function StepArrow({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 5 7" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M0 0l5 3.5L0 7z" />
    </svg>
  );
}

/** What a dish is served in, as large as the font: a bowl from the side, a plate from above. */
export function ContainerIcon({ kind }: { kind: "bowl" | "plate" }) {
  return (
    <svg
      className={styles.icon}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      data-container={kind}
    >
      {kind === "bowl" ? (
        <path d="M2.5 8.5h15a7.5 7 0 0 1-15 0zM7 17h6" />
      ) : (
        <>
          <ellipse cx="10" cy="11" rx="8" ry="5" />
          <ellipse cx="10" cy="11" rx="4.2" ry="2.3" strokeWidth="1.3" />
        </>
      )}
    </svg>
  );
}
