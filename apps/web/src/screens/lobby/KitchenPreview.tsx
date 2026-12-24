import { CHAPTERS, hasLevel } from "@kc/game-content";
import { useState } from "react";
import { stageLabel } from "../../campaign/stageLabel";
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
 * lock. A stage that is only looked at says so across the top: Start launches the chosen one.
 */
export function KitchenPreview({
  preview: { chapter, levelId, locked },
  playerCount,
  looking = false,
}: {
  preview: StagePreview;
  playerCount: PlayerCount;
  /** It is not the chosen stage. */
  looking?: boolean;
}) {
  const t = useT();
  const [failed, setFailed] = useState<string | null>(null);
  const picture = chapter === null || chapter === failed ? null : KITCHEN_URLS[chapter];
  const chapterKey = CHAPTERS.find((c) => c.id === chapter)?.nameKey;
  return (
    <div
      className={cx(styles.preview, picture === null && styles.planOnly)}
      data-testid="lobby-preview"
      data-chapter={chapter ?? undefined}
      data-locked={locked || undefined}
    >
      {picture === null ? null : (
        <img
          key={chapter}
          className={styles.kitchen}
          src={picture}
          alt=""
          onError={() => setFailed(chapter)}
        />
      )}
      {looking ? (
        <p className={styles.looking} data-testid="lobby-looking">
          {t("lobby.lookingAt", {
            stage:
              locked && chapterKey !== undefined && t.has(chapterKey)
                ? t(chapterKey)
                : stageLabel(t, levelId),
          })}
        </p>
      ) : null}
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
    </div>
  );
}
