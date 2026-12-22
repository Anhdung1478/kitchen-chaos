import { useT } from "../../i18n/useT";
import { useMatchHud } from "../../state/matchHud";
import { Badge } from "../../ui/Badge";
import styles from "./Hud.module.css";

/**
 * The team score and, from ×2, the combo chip. `pop` is the combo just risen to; the chip carries
 * the pop class while `pop` is set.
 */
export function ScoreBox({ pop }: { pop: number | null }) {
  const t = useT();
  const score = useMatchHud((s) => s.score);
  const combo = useMatchHud((s) => s.combo);
  return (
    <div className={styles.scoreBox}>
      <div className={styles.score} role="status" aria-live="polite" aria-atomic="true">
        <span className={styles.scoreLabel}>{t("hud.score")}</span>{" "}
        <span data-testid="hud-score" data-score={score}>
          {score}
        </span>
      </div>
      {combo >= 2 ? (
        <span
          // A new element per combo, so the pop animation runs again on a quick second rise.
          key={combo}
          className={pop === combo ? styles.pop : undefined}
          data-testid="hud-combo"
          data-combo={combo}
          data-pop={pop === combo ? "true" : undefined}
        >
          <Badge variant="warning">{t("hud.combo", { n: combo })}</Badge>
        </span>
      ) : null}
    </div>
  );
}
