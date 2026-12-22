import { cx } from "./cx";
import { Icon, type IconName } from "./icons";
import { uiClick } from "./uiSound";
import styles from "./IconButton.module.css";

export function IconButton({
  icon,
  label,
  variant = "ghost",
  size = "md",
  disabled = false,
  onClick,
  pressed,
  className,
  "data-testid": testId,
}: {
  icon: IconName;
  label: string;
  variant?: "ghost" | "primary";
  size?: "md" | "lg";
  disabled?: boolean;
  onClick?: () => void;
  /** Set for toggle buttons (for example the password reveal). */
  pressed?: boolean;
  className?: string;
  "data-testid"?: string;
}) {
  return (
    <button
      type="button"
      className={cx(styles.button, styles[variant], styles[size], className)}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      aria-disabled={disabled || undefined}
      onClick={(e) => {
        if (disabled) {
          e.preventDefault();
          return;
        }
        uiClick();
        onClick?.();
      }}
      data-testid={testId}
    >
      <Icon name={icon} size={size === "lg" ? 22 : 18} />
    </button>
  );
}
