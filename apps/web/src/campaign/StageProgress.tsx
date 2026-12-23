import { Fragment } from "react";
import { formatNumber } from "../i18n/translate";
import { useT } from "../i18n/useT";
import { Icon } from "../ui";
import type { CampaignSummary } from "./progress";
import styles from "./StageProgress.module.css";

/** Stands for a figure while a sentence is split round it; no text has it. */
const GAP = "\u0000";

/** A sentence with its figures set apart: the words are small, the figures are what is read. */
function Figures({ text, figures }: { text: string; figures: readonly string[] }) {
  return text.split(GAP).map((words, i) => (
    <Fragment key={i}>
      {words}
      {i < figures.length ? <span className={styles.figure}>{figures[i]}</span> : null}
    </Fragment>
  ));
}

/** "Stage 2-3 · 7 of 90 stars": how far the player is in the campaign. */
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
      <span className={styles.stage}>
        {stage === null ? (
          t("stage.allWon")
        ) : (
          <Figures text={t("stage.progress", { stage: GAP })} figures={[stage]} />
        )}
      </span>
      <span aria-hidden="true">·</span>
      <span className={styles.stars}>
        <Icon name="star" size={16} />
        <Figures
          text={t("stage.starsOf", { stars: GAP, total: GAP })}
          figures={[formatNumber(stars, t.lang), formatNumber(total, t.lang)]}
        />
      </span>
    </p>
  );
}
