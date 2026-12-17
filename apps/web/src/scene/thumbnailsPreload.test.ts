import { listLevels } from "@kc/game-content";
import { isValidElement, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { createT } from "../i18n/translate";
import { buildOrderCardData } from "../screens/hud/orderCardData";
import { matchIconKeys } from "./thumbnailsPreload";

/** The model key of an order card's icon element (a ModelIcon). */
function keyOf(icon: ReactNode): string {
  if (!isValidElement<{ modelKey?: string }>(icon) || icon.props.modelKey === undefined) {
    throw new Error("not a model icon");
  }
  return icon.props.modelKey;
}

/** Every model key the order cards show for a menu, read from the cards themselves. */
function cardKeys(menu: readonly string[]): Set<string> {
  const t = createT("en");
  const keys = new Set<string>();
  menu.forEach((recipeId, id) => {
    const card = buildOrderCardData(t, { id, recipeId, duration: 1, expiresAtTick: 1 });
    keys.add(keyOf(card.icon));
    for (const c of card.components) keys.add(keyOf(c.icon));
  });
  return keys;
}

describe("matchIconKeys", () => {
  it.each(listLevels({ includeTest: true }).map((l) => [l.id, l.menu] as const))(
    "names exactly the icons the order cards of %s can show, each once",
    (_id, menu) => {
      const keys = matchIconKeys(menu);
      expect(new Set(keys)).toEqual(cardKeys(menu));
      expect(new Set(keys).size).toBe(keys.length);
    },
  );

  it("skips a recipe it does not know", () => {
    expect(matchIconKeys(["nope"])).toEqual([]);
  });
});
