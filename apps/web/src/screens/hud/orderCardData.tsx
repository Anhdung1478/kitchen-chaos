import { getIngredient, getRecipe, type CookMethod } from "@kc/game-content";
import type { ReactNode } from "react";
import type { OrderView } from "../../game/entityView";
import { itemLabel } from "../../i18n/labels";
import type { MessageKey, T } from "../../i18n/types";
import { ModelIcon } from "../../ui/ModelIcon";
import type { OrderCardData } from "../../ui/OrderCard";
import type { Step } from "../../ui/stepIcons";
import styles from "./orderCardData.module.css";

const INGREDIENT_HUES = [12, 48, 95, 200, 280, 330, 25, 160];

function hueOf(name: string): number {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return INGREDIENT_HUES[h % INGREDIENT_HUES.length] ?? 0;
}

/** The icon's fallback until the pictures have loaded: a coloured dot that carries the name. */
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

/** How a component is cooked, and whether it is chopped first; null for one that is not cooked. */
function cooking(
  ingredient: string,
  state: "raw" | "chopped" | "cooked",
  method: CookMethod | null,
): { via: CookMethod; chopped: boolean } | null {
  if (state !== "cooked") return null;
  const tr = findIngredient(ingredient)?.transitions.find(
    (x) => x.to === "cooked" && (method === null || x.via === method),
  );
  const via = method ?? (tr !== undefined && tr.via !== "chop" ? tr.via : "boil");
  return { via, chopped: tr?.from === "chopped" };
}

function componentSteps(
  t: T,
  ingredient: string,
  state: "raw" | "chopped" | "cooked",
  method: CookMethod | null,
): string {
  if (state === "raw") return t("recipeStep.raw");
  if (state === "chopped") return t("recipeStep.chop", { board: t("station.board") });
  const cook = cooking(ingredient, state, method) ?? { via: "boil", chopped: false };
  const methodLabel = t(`method.${cook.via}`);
  const toolLabel = t(METHOD_TOOL[cook.via]);
  const cookText =
    methodLabel.toLowerCase() === toolLabel.toLowerCase()
      ? methodLabel
      : `${methodLabel} (${toolLabel})`;
  return cook.chopped ? t("recipeStep.chopAndCook", { cook: cookText }) : cookText;
}

/** The same in the order it is done, for the glyphs under the picture. */
function componentTodo(
  ingredient: string,
  state: "raw" | "chopped" | "cooked",
  method: CookMethod | null,
): Step[] {
  if (state === "chopped") return ["chop"];
  const cook = cooking(ingredient, state, method);
  if (cook === null) return [];
  return cook.chopped ? ["chop", cook.via] : [cook.via];
}

/** The size of a dish's picture beside its name, in CSS pixels. */
const DISH_ICON = 34;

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

/** What an order card shows, and the picture of the dish, for the lists that have room for it. */
export interface DishCardData extends OrderCardData {
  icon: ReactNode;
}

/**
 * What an order card shows: the dish name (`recipe.<id>`; dish names stay Vietnamese in English,
 * as the catalogue has them), what it is served in, and for each recipe component what to fetch and
 * what to do with it. The picture is always the raw thing, as it lies in its crate: what the player
 * looks for, and the one state in which every ingredient has a shape of its own. The coloured dot
 * shows until the pictures have loaded; the picture swaps in inside the icon, so the card itself
 * never re-renders for it.
 */
export function buildOrderCardData(t: T, order: OrderView): DishCardData {
  const key = `recipe.${order.recipeId}`;
  const title = t.has(key) ? t(key) : order.recipeId;
  const recipe = findRecipe(order.recipeId);
  const contents = dishContents(t, order.recipeId);
  return {
    id: order.id,
    recipeId: order.recipeId,
    title,
    label: dishLabel(title, contents),
    container: recipe?.container ?? "plate",
    icon: (
      <ModelIcon
        modelKey={`dish:${order.recipeId}`}
        size={DISH_ICON}
        alt={title}
        fallback={<Dot label={title} hue={hueOf(order.recipeId)} big />}
      />
    ),
    components: (recipe?.components ?? []).map((c, i) => {
      const method = c.method ?? null;
      const steps = componentSteps(t, c.ingredient, c.state, method);
      // The tooltip needs a pointer, so the icon's name says it too: what it is and how it is made.
      const label = `${itemLabel(t, c.ingredient, c.state, c.method)}: ${steps}`;
      return {
        key: `${i}-${c.ingredient}`,
        ingredientId: c.ingredient,
        icon: (
          <ModelIcon
            modelKey={`ingredient:${c.ingredient}:raw`}
            alt={label}
            fallback={<Dot label={label} hue={hueOf(c.ingredient)} />}
          />
        ),
        state: c.state,
        method,
        todo: componentTodo(c.ingredient, c.state, method),
        name: componentName(t, c.ingredient, c.state, method),
        steps,
      };
    }),
  };
}
