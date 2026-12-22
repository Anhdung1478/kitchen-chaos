import { CHAPTERS, hasLevel, stageNumber, type BestStars, type ChapterDef } from "@kc/game-content";
import { useState } from "react";
import { stageThatOpens, starCount } from "../../campaign/progress";
import { stageLabel, stageName } from "../../campaign/stageLabel";
import { useT } from "../../i18n/useT";
import type { PlayerCount } from "../../net/protocol";
import { Icon, StarRating, Tabs } from "../../ui";
import { LevelMiniMap } from "./LevelMiniMap";
import { OptionList, type OptionItem } from "./OptionList";
import styles from "./LevelPicker.module.css";

const OTHERS = "others";

/**
 * The campaign: a tab per chapter and its stages as a listbox. Everybody may look through the
 * chapters; a stage is picked only when `disabled` is false (the host) and it is open.
 */
export function LevelPicker({
  value,
  onChange,
  playerCount,
  openStages,
  ownStars,
  isHost,
  disabled,
  others = [],
  chapters = CHAPTERS,
  describedBy,
}: {
  value: string;
  onChange(id: string): void;
  playerCount: PlayerCount;
  /** The stages the host may choose. */
  openStages: readonly string[];
  /** This player's best stars; null while they are not known. */
  ownStars: BestStars | null;
  isHost: boolean;
  disabled: boolean;
  /** Levels outside the chapters, in a tab of their own when there are any. */
  others?: readonly string[];
  chapters?: readonly ChapterDef[];
  describedBy?: string;
}) {
  const t = useT();
  const home = chapters.find((c) => c.stages.includes(value))?.id ?? OTHERS;
  // The chapter looked at instead of the chosen stage's. Every new choice brings its own chapter
  // up and forgets it, so that a choice that comes back does not bring it back too.
  const [looking, setLooking] = useState<string | null>(null);
  const [chosen, setChosen] = useState(value);
  if (chosen !== value) {
    setChosen(value);
    setLooking(null);
  }
  const wanted = looking ?? home;
  const chapter = chapters.find((c) => c.id === wanted);
  const stages = chapter?.stages ?? others;

  const tabs = chapters.map((c, i) => {
    const name = t.has(c.nameKey) ? t(c.nameKey) : c.id;
    const count = ownStars === null ? null : starCount(ownStars, c.stages);
    const locked = !c.stages.some((id) => openStages.includes(id));
    return {
      key: c.id as string,
      testId: `lobby-chapter-${c.id}`,
      label: [
        `${i + 1}. ${name}`,
        ...(locked ? [t("stage.locked")] : []),
        ...(count === null ? [] : [t("stage.starsOf", { ...count })]),
      ].join(", "),
      content: (
        <span className={styles.tab}>
          <span className={styles.tabName}>
            {i + 1}. {name}
          </span>
          {locked ? (
            <Icon name="lock" size={14} />
          ) : count === null ? null : (
            <span className={styles.count}>
              <Icon name="star" size={14} />
              {count.stars}/{count.total}
            </span>
          )}
        </span>
      ),
    };
  });
  if (others.length > 0) {
    const label = t("stage.others");
    tabs.push({
      key: OTHERS,
      testId: "lobby-chapter-others",
      label,
      content: <span className={styles.tabName}>{label}</span>,
    });
  }

  const items = stages.map((id): OptionItem => {
    const number = stageNumber(id, chapters);
    const name = stageName(t, id);
    const locked = number !== null && !openStages.includes(id);
    const opener = locked
      ? stageThatOpens(id, openStages, isHost ? ownStars : null, chapters)
      : null;
    const reason = opener === null ? null : t("stage.winFirst", { stage: opener });
    const stars = number === null || ownStars === null ? null : toStars(ownStars[id]);
    return {
      id,
      testId: `lobby-level-${id}`,
      locked,
      label: [
        stageLabel(t, id, chapters),
        ...(locked ? [t("stage.locked")] : []),
        ...(reason === null ? [] : [reason]),
        ...(stars === null || (locked && stars === 0) ? [] : [t("stage.ownBest", { n: stars })]),
      ].join(", "),
      content: (
        <span className={styles.card} aria-hidden="true">
          <span className={styles.head}>
            {number === null ? null : <span className={styles.number}>{number}</span>}
            {locked ? <Icon name="lock" size={14} /> : null}
            {stars === null || (locked && stars === 0) ? null : (
              <span className={styles.stars} data-testid={`lobby-stars-${id}`} data-stars={stars}>
                <StarRating stars={stars} size="sm" />
              </span>
            )}
          </span>
          <span className={styles.name}>{name}</span>
          {locked ? (
            <span className={styles.lock} data-testid={`lobby-lock-${id}`}>
              {reason}
            </span>
          ) : hasLevel(id) ? (
            <span className={styles.map}>
              <LevelMiniMap levelId={id} playerCount={playerCount} cell={5} />
            </span>
          ) : null}
        </span>
      ),
    };
  });

  return (
    <Tabs
      tabs={tabs}
      active={chapter?.id ?? OTHERS}
      onChange={setLooking}
      className={styles.picker}
      panelFocusable={false}
      data-testid="lobby-chapters"
    >
      <OptionList
        label={t("lobby.map")}
        items={items}
        value={value}
        onPick={onChange}
        disabled={disabled}
        describedBy={describedBy}
        className={styles.stages}
        data-testid="lobby-level-list"
      />
    </Tabs>
  );
}

function toStars(n: number | undefined): 0 | 1 | 2 | 3 {
  return n === 1 || n === 2 || n === 3 ? n : 0;
}
