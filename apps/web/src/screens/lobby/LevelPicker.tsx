import { hasLevel } from "@kc/game-content";
import { useT } from "../../i18n/useT";
import type { PlayerCount } from "../../net/protocol";
import { LevelMiniMap } from "./LevelMiniMap";
import { OptionList } from "./OptionList";
import styles from "./LevelPicker.module.css";

/** The kitchens as a listbox with a mini map each. Interactive only when `disabled` is false (the host). */
export function LevelPicker({
  levels,
  value,
  onChange,
  playerCount,
  disabled,
  describedBy,
}: {
  levels: readonly string[];
  value: string;
  onChange(id: string): void;
  playerCount: PlayerCount;
  disabled: boolean;
  describedBy?: string;
}) {
  const t = useT();
  const items = levels.map((id) => {
    const key = `level.${id}`;
    const name = t.has(key) ? t(key) : id;
    return {
      id,
      testId: `lobby-level-${id}`,
      label: name,
      content: (
        <>
          <span className={styles.name} aria-hidden="true">
            {name}
          </span>
          {hasLevel(id) ? (
            <span className={styles.map} aria-hidden="true">
              <LevelMiniMap levelId={id} playerCount={playerCount} cell={5} />
            </span>
          ) : null}
        </>
      ),
    };
  });
  return (
    <OptionList
      label={t("lobby.map")}
      items={items}
      value={value}
      onPick={onChange}
      disabled={disabled}
      describedBy={describedBy}
      data-testid="lobby-level-list"
    />
  );
}
