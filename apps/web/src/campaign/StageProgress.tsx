import { useT } from "../i18n/useT";
import { Icon } from "../ui";
import type { CampaignSummary } from "./progress";
import styles from "./StageProgress.module.css";

/** "Stage 2-3 · 7 of 45 stars": how far the player is in the campaign. */
export function StageProgress({
  summary,
  "data-testid": testId,
}: {
  summary: CampaignSummary;
  "data-testid"?: string;
}) {
  const t = useT();
  const { stage, stars, total } = summary;
  return (
    <p
      className={styles.progress}
      data-testid={testId}
      data-stage={stage ?? "done"}
      data-stars={stars}
      data-total={total}
    >
      <span>{stage === null ? t("stage.allWon") : t("stage.progress", { stage })}</span>
      <span aria-hidden="true">·</span>
      <span className={styles.stars}>
        <Icon name="star" size={14} />
        {t("stage.starsOf", { stars, total })}
      </span>
    </p>
  );
}
