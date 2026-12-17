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
  dataCode,
  ariaLabel,
}: {
  label: string;
  size?: "default" | "small";
  state?: "normal" | "capturing" | "conflict" | "empty";
  onClick?: () => void;
  className?: string;
  "data-testid"?: string;
  /** The `KeyboardEvent.code` this cap shows, for tests and tools. */
  dataCode?: string;
  /** The accessible name, when the label alone (a bare "Q") does not say enough. */
  ariaLabel?: string;
}) {
  const text = state === "capturing" ? "…" : state === "empty" ? "—" : label;
  const classes = cx(styles.key, styles[size], styles[state], className);
  if (!onClick) {
    return (
      <kbd
        className={classes}
        data-state={state}
        data-testid={testId}
        data-code={dataCode}
        aria-label={ariaLabel}
      >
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
      data-code={dataCode}
      aria-label={ariaLabel}
    >
      {text}
    </button>
  );
}
