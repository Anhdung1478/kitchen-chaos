import { useT } from "../../i18n/useT";
import { useMatchHud } from "../../state/matchHud";
import { CountNumber } from "../../ui/CountNumber";
import { cx } from "../../ui/cx";
import styles from "./Hud.module.css";

/**
 * The team score, counting to each new value, and, from ×2, the combo. `pop` is the combo just risen to; the number carries the
 * pop class while `pop` is set.
 */
export function ScoreBox({ pop }: { pop: number | null }) {
  const t = useT();
  const score = useMatchHud((s) => s.score);
  const combo = useMatchHud((s) => s.combo);
  return (
    <div className={styles.scoreBox}>
      <div className={styles.score} role="status" aria-live="polite" aria-atomic="true">
        <span className={cx("kc-label", styles.scoreLabel)}>{t("hud.score")}</span>{" "}
        <span className="kc-num" data-testid="hud-score" data-score={score}>
          <CountNumber value={score} />
          <span className="kc-visually-hidden">{score}</span>
        </span>
      </div>
      {combo >= 2 ? (
        <span
          // A new element per combo, so the pop animation runs again on a quick second rise.
          key={combo}
          className={cx(styles.combo, pop === combo && styles.pop)}
          data-testid="hud-combo"
          data-combo={combo}
          data-pop={pop === combo ? "true" : undefined}
        >
          <span className="kc-visually-hidden">{t("hud.combo", { n: combo })}</span>
          <span aria-hidden="true">{t("hud.stackCount", { n: combo })}</span>
        </span>
      ) : null}
    </div>
  );
}
