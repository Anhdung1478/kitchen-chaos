import type { Ref } from "react";
import { cx } from "./cx";
import styles from "./ProgressRing.module.css";

const RADIUS = 17;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

function offsetFor(value01: number): number {
  const v = Number.isFinite(value01) ? Math.min(1, Math.max(0, value01)) : 0;
  return CIRCUMFERENCE * (1 - v);
}

/** Sets how full the ring is (0..1). Writes one attribute, so it is cheap to call every frame. */
export function setRingValue(el: SVGSVGElement, value01: number): void {
  el.querySelector("circle[data-ring-fill]")?.setAttribute(
    "stroke-dashoffset",
    String(offsetFor(value01)),
  );
}

export function ProgressRing({
  variant,
  size = 44,
  initial = 0,
  ringRef,
}: {
  variant: "progress" | "burn" | "warning" | "done";
  size?: 32 | 44;
  initial?: number;
  ringRef?: Ref<SVGSVGElement>;
}) {
  const value = variant === "done" ? 1 : initial;
  return (
    <svg
      ref={ringRef}
      className={cx(styles.ring, styles[variant])}
      width={size}
      height={size}
      viewBox="0 0 44 44"
      aria-hidden="true"
      focusable="false"
      data-variant={variant}
    >
      <circle className={styles.disc} cx="22" cy="22" r="21" />
      <circle className={styles.track} cx="22" cy="22" r={RADIUS} />
      <circle
        className={styles.fill}
        data-ring-fill=""
        cx="22"
        cy="22"
        r={RADIUS}
        strokeDasharray={CIRCUMFERENCE}
        strokeDashoffset={offsetFor(value)}
      />
      {variant === "warning" ? (
        <text className={styles.mark} x="22" y="23">
          !
        </text>
      ) : null}
      {variant === "done" ? (
        <path
          className={styles.check}
          d="M13 23l6 6 12-13"
          fill="none"
          stroke="currentColor"
          strokeWidth="5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : null}
    </svg>
  );
}
