import { getRecipe } from "@kc/game-content";
import type { OrderView } from "../../game/entityView";
import { itemLabel } from "../../i18n/labels";
import type { T } from "../../i18n/types";
import { ModelIcon } from "../../ui/ModelIcon";
import type { OrderCardData } from "../../ui/OrderCard";
import styles from "./orderCardData.module.css";

const INGREDIENT_HUES = [12, 48, 95, 200, 280, 330, 25, 160];

function hueOf(name: string): number {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return INGREDIENT_HUES[h % INGREDIENT_HUES.length] ?? 0;
}

/** The icon's fallback while (or where) no rendered image exists: a coloured dot that carries the name. */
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

/** Icon sizes in CSS pixels: they fit the card's 56 px dish slot and its ingredient cells (24-28 px, ui/hudLayout.ts). */
const DISH_ICON = 56;
const COMPONENT_ICON = 26;

/**
 * What an order card shows: the dish name (`recipe.<id>`; dish names stay Vietnamese in English,
 * as the catalogue has them) and one labelled icon per recipe component. Each icon is the model's
 * rendered thumbnail; the coloured dot shows until it is ready or where WebGL is unavailable. The
 * thumbnail swaps in inside the icon, so the card itself never re-renders for it.
 */
export function buildOrderCardData(t: T, order: OrderView): OrderCardData {
  const key = `recipe.${order.recipeId}`;
  const title = t.has(key) ? t(key) : order.recipeId;
  const recipe = findRecipe(order.recipeId);
  return {
    id: order.id,
    recipeId: order.recipeId,
    title,
    icon: (
      <ModelIcon
        modelKey={`dish:${order.recipeId}`}
        size={DISH_ICON}
        alt={title}
        fallback={<Dot label={title} hue={hueOf(order.recipeId)} big />}
      />
    ),
    components: (recipe?.components ?? []).map((c, i) => {
      const label = itemLabel(t, c.ingredient, c.state, c.method);
      const modelKey = `ingredient:${c.ingredient}:${c.state}${c.method ? `:${c.method}` : ""}`;
      return {
        key: `${i}-${c.ingredient}`,
        icon: (
          <ModelIcon
            modelKey={modelKey}
            size={COMPONENT_ICON}
            alt={label}
            fallback={<Dot label={label} hue={hueOf(c.ingredient)} />}
          />
        ),
        state: c.state,
        method: c.method ?? null,
      };
    }),
  };
}
