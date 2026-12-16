import { getRecipe } from "@kc/game-content";
import type { OrderView } from "../../game/entityView";
import { itemLabel } from "../../i18n/labels";
import type { T } from "../../i18n/types";
import type { OrderCardData } from "../../ui/OrderCard";
import styles from "./orderCardData.module.css";

const INGREDIENT_HUES = [12, 48, 95, 200, 280, 330, 25, 160];

function hueOf(name: string): number {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return INGREDIENT_HUES[h % INGREDIENT_HUES.length] ?? 0;
}

/** A stand-in for a model icon (Task 21): a coloured dot that still carries the item's name. */
function Dot({ label, hue, big = false }: { label: string; hue: number; big?: boolean }) {
  return (
    <span
      className={big ? styles.dish : styles.dot}
      role="img"
      aria-label={label}
      title={label}
      style={{ background: `hsl(${hue} 70% 60%)` }}
    />
  );
}

function findRecipe(id: string): ReturnType<typeof getRecipe> | null {
  try {
    return getRecipe(id);
  } catch {
    return null;
  }
}

/**
 * What an order card shows: the dish name (`recipe.<id>`; dish names stay Vietnamese in English,
 * as the catalogue has them) and one labelled icon per recipe component. Icons are fallback dots
 * until Task 21.
 */
export function buildOrderCardData(t: T, order: OrderView): OrderCardData {
  const key = `recipe.${order.recipeId}`;
  const title = t.has(key) ? t(key) : order.recipeId;
  const recipe = findRecipe(order.recipeId);
  return {
    id: order.id,
    recipeId: order.recipeId,
    title,
    icon: <Dot label={title} hue={hueOf(order.recipeId)} big />,
    components: (recipe?.components ?? []).map((c, i) => ({
      key: `${i}-${c.ingredient}`,
      icon: <Dot label={itemLabel(t, c.ingredient, c.state, c.method)} hue={hueOf(c.ingredient)} />,
      state: c.state,
      method: c.method ?? null,
    })),
  };
}
