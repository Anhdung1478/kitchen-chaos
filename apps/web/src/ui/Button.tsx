import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { cx } from "./cx";
import { Icon, type IconName } from "./icons";
import { uiClick } from "./uiSound";
import styles from "./Button.module.css";

/**
 * `primary` is the vermilion action that moves the game forward: one per screen. `ready` is its
 * pressed state. `secondary` and `accent` are the default lacquer button, `ghost` the quiet one
 * (leave, back, cancel) and `danger` the quiet one for what cannot be undone.
 */
export type ButtonVariant = "primary" | "ready" | "secondary" | "accent" | "ghost" | "danger";

/** A button waits this long before it looks as if it does: most answers come sooner. */
export const WAITING_LOOK_AFTER_MS = 250;

export function Button({
  variant = "primary",
  size = "md",
  icon,
  block = false,
  loading = false,
  disabled = false,
  type = "button",
  onClick,
  children,
  className,
  "data-testid": testId,
}: {
  variant?: ButtonVariant;
  size?: "sm" | "md" | "lg";
  icon?: IconName;
  block?: boolean;
  loading?: boolean;
  disabled?: boolean;
  type?: "button" | "submit";
  onClick?: () => void;
  children: ReactNode;
  className?: string;
  "data-testid"?: string;
}) {
  const inactive = disabled || loading;
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => setLate(true), WAITING_LOOK_AFTER_MS);
    return () => {
      clearTimeout(timer);
      setLate(false);
    };
  }, [loading]);
  const looksWaiting = loading && late;
  const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
    if (inactive) {
      e.preventDefault();
      return;
    }
    uiClick();
    onClick?.();
  };
  return (
    <button
      type={type}
      className={cx(styles.button, styles[variant], styles[size], block && styles.block, className)}
      aria-disabled={inactive || undefined}
      aria-busy={loading ? "true" : undefined}
      data-loading={looksWaiting || undefined}
      data-pressed={(loading && !looksWaiting && !disabled) || undefined}
      onClick={handleClick}
      data-testid={testId}
    >
      <span className={styles.label}>
        {icon ? <Icon name={icon} size={size === "sm" ? 16 : 20} /> : null}
        {children}
      </span>
      {looksWaiting ? (
        <span className={styles.loader} aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      ) : null}
    </button>
  );
}
