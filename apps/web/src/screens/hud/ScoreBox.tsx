import { useT } from "../../i18n/useT";
import { useMatchHud } from "../../state/matchHud";
import { Badge } from "../../ui/Badge";
import styles from "./Hud.module.css";

/**
 * The team score and, from ×2, the combo chip. `pop` is the combo an order just raised it to (from
 * the events); the chip plays its pop animation again for every new value.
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
          key={pop === combo ? `pop-${combo}` : "still"}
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
