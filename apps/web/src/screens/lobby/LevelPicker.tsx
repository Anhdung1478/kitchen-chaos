import { CHAPTERS, stageNumber, type BestStars, type ChapterDef } from "@kc/game-content";
import { stageThatOpens, starCount } from "../../campaign/progress";
import { stageLabel, stageName } from "../../campaign/stageLabel";
import { useT } from "../../i18n/useT";
import { Icon, StarRating, Tabs } from "../../ui";
import { cx } from "../../ui/cx";
import { KITCHEN_FOCUS, KITCHEN_URLS } from "../../ui/kitchenPictures";
import { OptionList, type OptionItem } from "./OptionList";
import { OTHERS, tabOf } from "./stagePreview";
import styles from "./LevelPicker.module.css";

/** More chapters than this do not fit in one row of tabs: they take rows of three. */
const ONE_ROW = 3;

/**
 * The campaign: a tab per chapter and its stages as a listbox. Everybody may look through the
 * chapters; a stage is picked only when `disabled` is false (the host) and it is open.
 */
export function LevelPicker({
  value,
  onChange,
  looking,
  onLook,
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
  /** The tab looked at instead of the chosen stage's (useLookedAt). */
  looking: string | null;
  onLook(tab: string): void;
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
  const wanted = looking ?? tabOf(value, chapters);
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
          {c === chapter ? (
            <span
              className={styles.thumbnail}
              style={{
                backgroundImage: `url("${KITCHEN_URLS[c.id]}")`,
                backgroundPosition: KITCHEN_FOCUS[c.id],
              }}
              data-thumbnail={c.id}
            />
          ) : null}
          <span className={styles.tabName}>
            {i + 1} · {name}
          </span>
          {locked ? (
            <Icon name="lock" size={14} />
          ) : count === null ? null : (
            <span className={styles.count}>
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
        <span className={styles.node} aria-hidden="true">
          {number === null ? null : <span className={styles.number}>{number}</span>}
          <span className={styles.name}>{name}</span>
          <span className={styles.marks}>
            {locked ? <Icon name="lock" size={13} /> : null}
            {stars === null || (locked && stars === 0) ? null : (
              <span className={styles.stars} data-testid={`lobby-stars-${id}`} data-stars={stars}>
                <StarRating stars={stars} size="sm" />
              </span>
            )}
          </span>
          {locked ? (
            <span className={styles.reason} data-testid={`lobby-lock-${id}`}>
              {reason}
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
      onChange={onLook}
      className={cx(styles.picker, chapters.length > ONE_ROW && styles.rows)}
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
