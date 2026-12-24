import { hasLevel, stageNumber } from "@kc/game-content";
import { stageName } from "../../campaign/stageLabel";
import { useT } from "../../i18n/useT";
import type { PlayerCount } from "../../net/protocol";
import { Icon } from "../../ui";
import { cx } from "../../ui/cx";
import { KITCHEN_URLS } from "../../ui/kitchenPictures";
import { SLOT_COLOR_NAMES } from "../../ui/theme";
import { LevelMiniMap } from "./LevelMiniMap";
import type { StagePreview } from "./stagePreview";
import styles from "./KitchenPreview.module.css";

/**
 * The chapter's kitchen, with the stage's floor plan in its corner: where this many chefs start. A
 * level of no chapter has no picture, and its plan fills the box. A locked chapter is dark, under a
 * lock.
 */
export function KitchenPreview({
  preview: { chapter, levelId, locked },
  playerCount,
  looking = false,
}: {
  preview: StagePreview;
  playerCount: PlayerCount;
  /** It is not the chosen stage: its name stands on it. */
  looking?: boolean;
}) {
  const t = useT();
  return (
    <div
      className={cx(styles.preview, chapter === null && styles.planOnly)}
      data-testid="lobby-preview"
      data-chapter={chapter ?? undefined}
      data-locked={locked || undefined}
    >
      {chapter === null ? null : (
        <img key={chapter} className={styles.kitchen} src={KITCHEN_URLS[chapter]} alt="" />
      )}
      {locked ? (
        <p className={styles.lock}>
          <Icon name="lock" size={28} />
          {t("stage.locked")}
        </p>
      ) : hasLevel(levelId) ? (
        <div className={styles.plan}>
          <LevelMiniMap levelId={levelId} playerCount={playerCount} />
          <h4 className={styles.forPlayers}>
            <span className={styles.dots} aria-hidden="true">
              {SLOT_COLOR_NAMES.slice(0, playerCount).map((colour) => (
                <i key={colour} style={{ background: `var(--kc-slot-${colour})` }} />
              ))}
            </span>
            <span>{t.plural("difficulty.forPlayers", playerCount)}</span>
          </h4>
        </div>
      ) : null}
      {looking && !locked ? (
        <p className={styles.name}>
          {[stageNumber(levelId), stageName(t, levelId)].filter((part) => part !== null).join(" ")}
        </p>
      ) : null}
    </div>
  );
}
