import { TICK_RATE } from "@kc/shared";

/** Length of one fixed simulation step, in seconds. */
export const FIXED_DT = 1 / TICK_RATE;

// Interim public surface: the finished modules only. Task 10 replaces this file with the full contracts §3.14 index.
export { createRng, type Rng } from "./rng";
export {
  loadLevel,
  stationAt,
  isWalkableTile,
  type LevelRuntime,
  type StationInstance,
  type FireState,
  type TilePos,
  type InitialEquipment,
} from "./level";
export {
  TICK_DT,
  toMoveInput,
  stepMovement,
  resolveTileCollision,
  quantizeFacing,
  facingVector,
  setTileSolid,
  createCollisionWorld,
  bodyFromSnap,
  type ChefBody,
  type MoveInput,
  type CollisionWorld,
} from "./physics";
export { selectProfile } from "./difficulty";
export { tipFor, starsFor, type ScoreState } from "./scoring";
