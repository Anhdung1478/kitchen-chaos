// The public index (contracts §3.14).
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
  selectInteractRule,
  SECOND_PRESS_TICKS,
  selectPrepKind,
  promptFor,
  finishedDishOf,
  throwAimFor,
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
  type ThrowAimInput,
  type FlightEnd,
} from "./interaction";
export { type Order } from "./orders";
export { tipFor, starsFor, type ScoreState } from "./scoring";
export {
  applyEnvSnaps,
  predictEnvStep,
  predictAfterMove,
  settleChefsOffTiles,
  walkersAt,
  carsAt,
  carWarnings,
  planksAt,
  ENV_MECHANICS,
  type EnvMechanic,
  type EnvRuntime,
  type WalkerAt,
  type CarAt,
  type PlankAt,
} from "./environment";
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
