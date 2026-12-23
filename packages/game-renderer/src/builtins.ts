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
import { registerBusyStreet } from "./environments/busy-street/register";
import { registerSkyBalloons } from "./environments/sky-balloons/register";
import { registerVolcanoRim } from "./environments/volcano-rim/register";
import { registerTestEnv } from "./environments/test-kitchen/register";
import type { ModelRegistry } from "./registry";
import { registerStations } from "./stations/register";

export type Registrar = (registry: ModelRegistry) => void;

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
  registerBusyStreet,
  registerSkyBalloons,
  registerVolcanoRim,
];
