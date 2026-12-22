import { CHEFS } from "@kc/game-content";
import { useT } from "../../i18n/useT";
import type { RoomPlayer } from "../../net/protocol";
import { ChefPortrait } from "../../ui";
import { SLOT_COLOR_NAMES } from "../../ui/theme";
import { OptionList } from "./OptionList";
import styles from "./ChefPicker.module.css";

const NOBODY: ReadonlyMap<string, RoomPlayer["slot"]> = new Map();

/**
 * The six chefs as a listbox of portraits, and the chosen one's name under it. Ids come from the
 * content package; names from the catalogue.
 */
export function ChefPicker({
  value,
  onChange,
  testIdPrefix,
  disabled = false,
  wornBy = NOBODY,
}: {
  value: string;
  onChange(id: string): void;
  testIdPrefix: string;
  disabled?: boolean;
  /** The chefs other players wear, with their slots: shown grey with that slot's dot, still free to pick. */
  wornBy?: ReadonlyMap<string, RoomPlayer["slot"]>;
}) {
  const t = useT();
  const nameOf = (c: (typeof CHEFS)[number]) => (t.has(c.nameKey) ? t(c.nameKey) : c.id);
  const items = CHEFS.map((c) => {
    const slot = c.id === value ? undefined : wornBy.get(c.id);
    return {
      id: c.id,
      testId: `${testIdPrefix}-${c.id}`,
      label: nameOf(c),
      content: (
        <span className={styles.chef} data-worn={slot !== undefined || undefined}>
          <ChefPortrait chefId={c.id} className={styles.portrait} />
          {slot === undefined ? null : (
            <i
              className={styles.dot}
              style={{ background: `var(--kc-slot-${SLOT_COLOR_NAMES[slot]})` }}
            />
          )}
        </span>
      ),
    };
  });
  const chosen = CHEFS.find((c) => c.id === value);
  return (
    <>
      <OptionList
        label={t("lobby.chooseChef")}
        items={items}
        value={value}
        onPick={onChange}
        disabled={disabled}
        className={styles.chefs}
        data-testid={`${testIdPrefix}-list`}
      />
      {/* The chosen option says it to a screen reader. */}
      <p className={styles.name} aria-hidden="true">
        {chosen === undefined ? null : nameOf(chosen)}
      </p>
    </>
  );
}
