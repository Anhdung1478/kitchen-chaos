import { useT } from "../../i18n/useT";
import styles from "./PersonalBestBadge.module.css";

/**
 * A personal best as one line of gold with a small lit star. Without a `label` it is the mark of a
 * past match: that match set a personal best when it was played (not that it is the best today).
 */
export function PersonalBestBadge({ label }: { label?: string }) {
  const t = useT();
  const hint = label === undefined ? t("history.pbHint") : undefined;
  return (
    <span className={styles.best} title={hint}>
      <svg className={styles.star} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
        <path d="M10 1.8l2.5 5.2 5.7.7-4.2 3.9 1.1 5.6-5.1-2.8-5.1 2.8 1.1-5.6-4.2-3.9 5.7-.7z" />
      </svg>
      {label ?? t("history.pb")}
      {hint === undefined ? null : <span className="kc-visually-hidden">{hint}</span>}
    </span>
  );
}
