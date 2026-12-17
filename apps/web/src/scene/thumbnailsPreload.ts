import { getRecipe } from "@kc/game-content";

/**
 * The model keys of every icon a match's order cards can show: each dish on the level's menu and
 * each of its components (ingredient, state and cooking method), as the order card names them
 * (screens/hud/orderCardData.tsx; thumbnailsPreload.test checks the two agree). Unknown recipes are
 * skipped. Each key appears once.
 */
export function matchIconKeys(menu: readonly string[]): string[] {
  const keys = new Set<string>();
  for (const id of menu) {
    let components: ReturnType<typeof getRecipe>["components"];
    try {
      components = getRecipe(id).components;
    } catch {
      continue;
    }
    keys.add(`dish:${id}`);
    for (const c of components) {
      keys.add(`ingredient:${c.ingredient}:${c.state}${c.method ? `:${c.method}` : ""}`);
    }
  }
  return [...keys];
}
