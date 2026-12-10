import { cx } from "./cx";
import { uiClick } from "./uiSound";
import styles from "./Toggle.module.css";

export function Toggle({
  checked,
  onChange,
  label,
  disabled = false,
  className,
  "data-testid": testId,
}: {
  checked: boolean;
  onChange(v: boolean): void;
  label: string;
  disabled?: boolean;
  className?: string;
  "data-testid"?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-disabled={disabled || undefined}
      className={cx(styles.toggle, checked && styles.on, className)}
      onClick={() => {
        if (disabled) return;
        uiClick();
        onChange(!checked);
      }}
      data-testid={testId}
    >
      <span className={styles.knob} />
    </button>
  );
}
