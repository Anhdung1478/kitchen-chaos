/**
 * The hand-painted pantry. The pieces the dishes are made of: a split loaf, a heap of rice, a nest or single noodles
 * of either kind, a rice-paper roll and a ladle of curry sauce, each with its palette.
 */
export {
  BREAD,
  loaf,
  loafLid,
  loafLower,
  splitLoaf,
  type BreadFinish,
  type SplitLoaf,
} from "./bread";
export { CURRY, currySauce, type CurrySauce } from "./curry";
export {
  HANK,
  NOODLE,
  NOODLE_SIZE,
  Pile,
  noodleHank,
  noodleNest,
  noodleStrand,
  type HankLook,
  type NoodleFinish,
  type NoodleKind,
  type NoodleNest,
  type Soak,
  type StrandLook,
} from "./noodles";
export { RICE, riceMound, type RiceFinish, type RiceMound } from "./rice";
export { RICE_PAPER, ricePaperRoll, type Wrapper } from "./rice-paper";
