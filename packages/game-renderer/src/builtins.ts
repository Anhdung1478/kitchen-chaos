import { registerChefs } from "./chefs/register";
import { registerCookware } from "./cookware/register";
import { registerFilledBread } from "./dishes/filled-bread";
import { registerDishes } from "./dishes/register";
import { registerPantry } from "./ingredients/pantry/register";
import { registerProduce } from "./ingredients/produce/register";
import { registerProteins } from "./ingredients/proteins/register";
import { registerNightMarketEnv } from "./environments/night-market/register";
import { registerFloatingEnv } from "./environments/floating-restaurant/register";
import { registerStarterEnv } from "./environments/starter-kitchen/register";
import { createTestEnv } from "./environments/test-kitchen/env";
import { registerTestEnv } from "./environments/test-kitchen/register";
import type { ModelRegistry } from "./registry";
import { registerStations } from "./stations/register";

export type Registrar = (registry: ModelRegistry) => void;

/** Until their own kitchens are built, the new themes have the surroundings of the test kitchen: none. */
const registerPlaceholderEnvs: Registrar = (registry) => {
  for (const theme of ["busy-street", "sky-balloons", "volcano-rim"]) {
    registry.register(`env:${theme}`, createTestEnv, { replace: true, mode: "fresh" });
  }
};

/** Family tasks append their registrars here; each registers its keys with replace: true. */
export const BUILTIN_REGISTRARS: readonly Registrar[] = [
  registerChefs,
  registerProduce,
  registerPantry,
  registerProteins,
  registerCookware,
  registerDishes,
  registerFilledBread,
  registerStations,
  registerStarterEnv,
  registerTestEnv,
  registerFloatingEnv,
  registerNightMarketEnv,
  registerPlaceholderEnvs,
];
