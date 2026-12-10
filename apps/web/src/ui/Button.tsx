import type { MouseEvent, ReactNode } from "react";
import { cx } from "./cx";
import { Icon, type IconName } from "./icons";
import { uiClick } from "./uiSound";
import styles from "./Button.module.css";

export type ButtonVariant = "primary" | "secondary" | "accent" | "ghost" | "danger";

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
      data-loading={loading || undefined}
      onClick={handleClick}
      data-testid={testId}
    >
      <span className={styles.label}>
        {icon ? <Icon name={icon} size={size === "sm" ? 18 : 24} /> : null}
        {children}
      </span>
      {loading ? (
        <span className={styles.loader} aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      ) : null}
    </button>
  );
}
