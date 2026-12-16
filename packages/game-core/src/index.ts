// The public index (contracts §3.14): the lines of the modules finished so far. Later tasks add
// the recipes, interaction, orders, environment and snapshot lines, and buildResult (Task 26).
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
  resolveChefPushes,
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
export { type Item, type ItemLocation, type DirtyCounts, checkInvariants } from "./items";
export {
  componentOf,
  componentMatches,
  isValidPartial,
  isExactDish,
  matchOrder,
  type Component,
  type Dish,
} from "./recipes";
export {
  findTarget,
  findFireTarget,
  findDropTile,
  selectInteractRule,
  selectPrepKind,
  promptFor,
  finishedDishOf,
  type Target,
  type TargetCandidates,
  type ItemView,
  type StationView,
  type InteractView,
  type InteractRule,
  type RejectReason,
  type PrepKind,
  type SnapViewInput,
  type Prompt,
} from "./interaction";
export { type Order } from "./orders";
export { tipFor, starsFor, type ScoreState } from "./scoring";
export {
  createMatch,
  queueInput,
  tickMatch,
  setPlayerConnected,
  removePlayer,
  getPlayer,
  buildResult,
  type MatchState,
  type MatchPhase,
  type MatchPlayerInit,
  type PlayerState,
  type Slot,
  type InputQueueState,
} from "./match";
export { buildSnapshot, commitSnapshot } from "./snapshot";
