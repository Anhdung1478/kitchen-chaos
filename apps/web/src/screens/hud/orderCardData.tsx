import { getIngredient, getRecipe, type CookMethod } from "@kc/game-content";
import type { OrderView } from "../../game/entityView";
import { itemLabel } from "../../i18n/labels";
import type { MessageKey, T } from "../../i18n/types";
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

const METHOD_TOOL: Record<CookMethod, MessageKey> = {
  boil: "equipment.pot",
  fry: "equipment.pan",
  steam: "equipment.steamer",
  grill: "station.grill",
};

function findIngredient(id: string): ReturnType<typeof getIngredient> | null {
  try {
    return getIngredient(id);
  } catch {
    return null;
  }
}

function componentName(
  t: T,
  ingredient: string,
  state: "raw" | "chopped" | "cooked",
  method: CookMethod | null,
): string {
  const rawName = itemLabel(t, ingredient);
  if (state !== "cooked") return rawName;
  const cookedKey = method
    ? `ingredientAs.${ingredient}.cooked-${method}`
    : `ingredientAs.${ingredient}.cooked`;
  const altKey = `ingredientAs.${ingredient}.cooked`;
  const special = t.has(cookedKey) ? t(cookedKey) : t.has(altKey) ? t(altKey) : null;
  return special && special !== rawName ? `${rawName} → ${special}` : rawName;
}

function componentSteps(
  t: T,
  ingredient: string,
  state: "raw" | "chopped" | "cooked",
  method: CookMethod | null,
): string {
  if (state === "raw") return t("recipeStep.raw");
  if (state === "chopped") return t("recipeStep.chop", { board: t("station.board") });
  const def = findIngredient(ingredient);
  const tr = def?.transitions.find(
    (x) => x.to === "cooked" && (method === null || x.via === method),
  );
  const via: CookMethod = method ?? (tr !== undefined && tr.via !== "chop" ? tr.via : "boil");
  const methodLabel = t(`method.${via}`);
  const toolLabel = t(METHOD_TOOL[via]);
  const cookText =
    methodLabel.toLowerCase() === toolLabel.toLowerCase()
      ? methodLabel
      : `${methodLabel} (${toolLabel})`;
  return tr?.from === "chopped" ? t("recipeStep.chopAndCook", { cook: cookText }) : cookText;
}

/** Icon sizes in CSS pixels: they fit the card's 34 px dish slot and its 32 px ingredient cells (ui/hudLayout.ts). */
const DISH_ICON = 34;
const COMPONENT_ICON = 32;

export interface DishIngredient {
  key: string;
  modelKey: string;
  /** What is in the dish: "Grilled pork", "Lettuce". */
  name: string;
  hue: number;
}

/** The ingredients of a dish as the lists show them; none for an unknown recipe. */
export function dishContents(t: T, recipeId: string): DishIngredient[] {
  return (findRecipe(recipeId)?.components ?? []).map((c, i) => ({
    key: `${i}-${c.ingredient}`,
    modelKey: `ingredient:${c.ingredient}:${c.state}${c.method ? `:${c.method}` : ""}`,
    name: itemLabel(t, c.ingredient, c.state, c.method),
    hue: hueOf(c.ingredient),
  }));
}

/** The accessible name of a card or a list row: the dish and its ingredients, each once. */
export function dishLabel(title: string, contents: readonly DishIngredient[]): string {
  return contents.length === 0 ? title : `${title}: ${contents.map((c) => c.name).join(", ")}`;
}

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
  const contents = dishContents(t, order.recipeId);
  return {
    id: order.id,
    recipeId: order.recipeId,
    title,
    label: dishLabel(title, contents),
    icon: (
      <ModelIcon
        modelKey={`dish:${order.recipeId}`}
        size={DISH_ICON}
        alt={title}
        fallback={<Dot label={title} hue={hueOf(order.recipeId)} big />}
      />
    ),
    components: (recipe?.components ?? []).map((c, i) => {
      const modelKey = `ingredient:${c.ingredient}:${c.state}${c.method ? `:${c.method}` : ""}`;
      const method = c.method ?? null;
      const steps = componentSteps(t, c.ingredient, c.state, method);
      // The tooltip needs a pointer, so the icon's name says it too: what it is and how it is made.
      const label = `${itemLabel(t, c.ingredient, c.state, c.method)}: ${steps}`;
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
        method,
        name: componentName(t, c.ingredient, c.state, method),
        steps,
      };
    }),
  };
}
