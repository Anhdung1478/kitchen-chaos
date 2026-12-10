import { cx } from "./cx";
import { uiClick } from "./uiSound";
import styles from "./KeyCap.module.css";

export function KeyCap({
  label,
  size = "default",
  state = "normal",
  onClick,
  className,
  "data-testid": testId,
}: {
  label: string;
  size?: "default" | "small";
  state?: "normal" | "capturing" | "conflict" | "empty";
  onClick?: () => void;
  className?: string;
  "data-testid"?: string;
}) {
  const text = state === "capturing" ? "…" : state === "empty" ? "—" : label;
  const classes = cx(styles.key, styles[size], styles[state], className);
  if (!onClick) {
    return (
      <kbd className={classes} data-state={state} data-testid={testId}>
        {text}
      </kbd>
    );
  }
  return (
    <button
      type="button"
      className={cx(classes, styles.interactive)}
      data-state={state}
      onClick={() => {
        uiClick();
        onClick();
      }}
      data-testid={testId}
    >
      {text}
    </button>
  );
}
