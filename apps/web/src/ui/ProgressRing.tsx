import { useCallback, type Ref } from "react";
import { cx } from "./cx";
import styles from "./ProgressRing.module.css";

const RADIUS = 17;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
// A full circle drawn clockwise from 12 o'clock, so the fill needs no rotation.
const ARC = `M22 ${22 - RADIUS}a${RADIUS} ${RADIUS} 0 1 1 0 ${2 * RADIUS}a${RADIUS} ${RADIUS} 0 1 1 0 ${-2 * RADIUS}`;

function offsetFor(value01: number): string {
  const v = Number.isFinite(value01) ? Math.min(1, Math.max(0, value01)) : 0;
  return String(CIRCUMFERENCE * (1 - v));
}

interface FillState {
  fill: SVGPathElement;
  offset: string;
}
// The fill element of each ring, registered by the ref ProgressRing hands out, so per-frame calls skip querySelector.
const fills = new WeakMap<SVGSVGElement, FillState>();

/** Sets how full the ring is (0..1). Writes one attribute, and only when it changed: cheap every frame. */
export function setRingValue(el: SVGSVGElement, value01: number): void {
  let state = fills.get(el);
  if (!state) {
    const fill = el.querySelector<SVGPathElement>("path[data-ring-fill]");
    if (!fill) return;
    state = { fill, offset: fill.getAttribute("stroke-dashoffset") ?? "" };
    fills.set(el, state);
  }
  const offset = offsetFor(value01);
  if (offset === state.offset) return;
  state.offset = offset;
  state.fill.setAttribute("stroke-dashoffset", offset);
}

/**
 * A progress ring. Drive it through `ringRef` and `setRingValue`. The `done` variant fades out by
 * CSS, but callers must remove it with their own timer: do not rely on `animationend` (it never
 * fires under reduced motion).
 */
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
  const setRef = useCallback(
    (svg: SVGSVGElement | null) => {
      if (svg) {
        const fill = svg.querySelector<SVGPathElement>("path[data-ring-fill]");
        if (fill) fills.set(svg, { fill, offset: fill.getAttribute("stroke-dashoffset") ?? "" });
      }
      if (typeof ringRef === "function") ringRef(svg);
      else if (ringRef) ringRef.current = svg;
    },
    [ringRef],
  );
  return (
    <svg
      ref={setRef}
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
      <path
        className={styles.fill}
        data-ring-fill=""
        d={ARC}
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
