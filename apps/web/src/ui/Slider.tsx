import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { cx } from "./cx";
import styles from "./Slider.module.css";

export function Slider({
  value,
  onChange,
  label,
  min = 0,
  max = 100,
  step = 5,
  formatValue = String,
  disabled = false,
  className,
  "data-testid": testId,
}: {
  value: number;
  onChange(v: number): void;
  label: string;
  min?: number;
  max?: number;
  step?: number;
  /** Text for the value readout and `aria-valuetext`; defaults to the plain number. */
  formatValue?: (value: number) => string;
  disabled?: boolean;
  className?: string;
  "data-testid"?: string;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  const commit = (v: number) => {
    const next = clamp(v);
    if (next !== value) onChange(next);
  };
  const percent = max === min ? 0 : ((clamp(value) - min) / (max - min)) * 100;

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const page = step * 4;
    const deltas: Record<string, number> = {
      ArrowRight: step,
      ArrowUp: step,
      ArrowLeft: -step,
      ArrowDown: -step,
      PageUp: page,
      PageDown: -page,
    };
    const delta = deltas[e.key];
    if (delta !== undefined) commit(value + delta);
    else if (e.key === "Home") commit(min);
    else if (e.key === "End") commit(max);
    else return;
    e.preventDefault();
  };

  const fromPointer = (e: PointerEvent<HTMLDivElement>) => {
    const track = trackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    if (rect.width === 0) return;
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    commit(min + Math.round((ratio * (max - min)) / step) * step);
  };

  return (
    <div className={cx(styles.slider, className)} data-testid={testId}>
      <div
        ref={trackRef}
        className={styles.track}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={formatValue(value)}
        aria-disabled={disabled || undefined}
        onKeyDown={handleKeyDown}
        onPointerDown={(e) => {
          if (disabled) return;
          e.currentTarget.setPointerCapture?.(e.pointerId);
          fromPointer(e);
        }}
        onPointerMove={(e) => {
          if (!disabled && e.buttons === 1) fromPointer(e);
        }}
      >
        <div className={styles.fill} style={{ width: `${percent}%` }} />
        <div className={styles.knob} style={{ left: `${percent}%` }} />
      </div>
      <span className={styles.value} aria-hidden="true">
        {formatValue(value)}
      </span>
    </div>
  );
}
