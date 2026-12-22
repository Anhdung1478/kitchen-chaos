import { useT } from "../../i18n/useT";
import { useMatchHud } from "../../state/matchHud";
import { cx } from "../../ui/cx";
import styles from "./CountdownOverlay.module.css";

/** 3, 2, 1, COOK! in the centre of the screen; each step settles in. Nothing when there is no countdown. */
export function CountdownOverlay() {
  const t = useT();
  const n = useMatchHud((s) => s.countdown);
  if (n === null) return null;
  return (
    <div className={styles.root} data-testid="hud-countdown" data-n={n} role="status">
      {/* The key remounts the word so that its entrance plays again for every step. */}
      <span key={n} className={cx(styles.word, n === 0 && "kc-upper", n === 0 && styles.go)}>
        {n === 0 ? t("hud.go") : n}
      </span>
    </div>
  );
}
