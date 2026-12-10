import { useEffect } from "react";
import { useT } from "../i18n/useT";
import { useToasts, type ToastItem } from "../state/toasts";
import { cx } from "./cx";
import { Icon } from "./icons";
import styles from "./Toast.module.css";

const DISMISS_MS = 4000;
const DISMISS_ERROR_MS = 6000;

function Toast({ item }: { item: ToastItem }) {
  const t = useT();
  const dismiss = useToasts((s) => s.dismiss);
  const { id, variant } = item;
  useEffect(() => {
    const timer = setTimeout(
      () => dismiss(id),
      variant === "error" ? DISMISS_ERROR_MS : DISMISS_MS,
    );
    return () => clearTimeout(timer);
  }, [id, variant, dismiss]);
  return (
    <div
      className={cx(styles.toast, styles[variant])}
      role={variant === "error" ? "alert" : "status"}
      data-variant={variant}
    >
      <span className={styles.text}>{item.text}</span>
      <button
        type="button"
        className={styles.close}
        aria-label={t("common.close")}
        title={t("common.close")}
        onClick={() => dismiss(id)}
      >
        <Icon name="cross" size={18} />
      </button>
    </div>
  );
}

/** Renders the toast queue at the top centre; mount it once. */
export function ToastHost() {
  const items = useToasts((s) => s.items);
  return (
    <div className={styles.host} aria-live="polite" data-testid="toast-host">
      {items.map((item) => (
        <Toast key={item.id} item={item} />
      ))}
    </div>
  );
}
