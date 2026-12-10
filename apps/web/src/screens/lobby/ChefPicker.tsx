import { CHEFS } from "@kc/game-content";
import { useT } from "../../i18n/useT";
import { ChefPortrait } from "../../ui";
import { OptionList } from "./OptionList";

/** The six chefs as a listbox. Ids come from the content package; names from the catalogue. */
export function ChefPicker({
  value,
  onChange,
  testIdPrefix,
  disabled = false,
}: {
  value: string;
  onChange(id: string): void;
  testIdPrefix: string;
  disabled?: boolean;
}) {
  const t = useT();
  const items = CHEFS.map((c) => {
    const name = t.has(c.nameKey) ? t(c.nameKey) : c.id;
    return {
      id: c.id,
      testId: `${testIdPrefix}-${c.id}`,
      label: name,
      content: (
        <>
          <ChefPortrait chefId={c.id} size={56} />
          <span aria-hidden="true">{name}</span>
        </>
      ),
    };
  });
  return (
    <OptionList
      label={t("lobby.chooseChef")}
      items={items}
      value={value}
      onPick={onChange}
      disabled={disabled}
      data-testid={`${testIdPrefix}-list`}
    />
  );
}
