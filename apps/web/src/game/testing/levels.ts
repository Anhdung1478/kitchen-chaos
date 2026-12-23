// The fixture levels of game-core's own tests for walkers, cars, planks and eruptions. Test-only: no
// production module imports this file. They are not in the package's public index on purpose: that
// index is bundled into the game.
export { LEVEL_BALLOONS } from "../../../../../packages/game-core/src/testing/balloons";
export { LEVEL_STREET } from "../../../../../packages/game-core/src/testing/street";
export {
  LEVEL_QUIET_VOLCANO,
  eruptionOf,
} from "../../../../../packages/game-core/src/testing/volcano";
