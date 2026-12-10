import { deepFreeze } from "./freeze";
import {
  ChefDefSchema,
  SlotColorDefSchema,
  parseList,
  type ChefDef,
  type SlotColorDef,
} from "./schema";

const RAW_CHEFS = [
  {
    id: "tomato",
    nameKey: "chef.tomato",
    uniformColor: "#d9402f",
    hat: "tall",
    face: "round-eyes",
  },
  {
    id: "basil",
    nameKey: "chef.basil",
    uniformColor: "#3f9d4a",
    hat: "puffy",
    face: "sleepy-eyes",
  },
  {
    id: "blueberry",
    nameKey: "chef.blueberry",
    uniformColor: "#3f6fd8",
    hat: "bandana",
    face: "big-smile",
  },
  { id: "mango", nameKey: "chef.mango", uniformColor: "#f2b72c", hat: "beret", face: "freckles" },
  { id: "taro", nameKey: "chef.taro", uniformColor: "#7b4fb5", hat: "tall-leaf", face: "glasses" },
  {
    id: "peach",
    nameKey: "chef.peach",
    uniformColor: "#f28c4a",
    hat: "headband",
    face: "rosy-cheeks",
  },
];

const RAW_SLOT_COLORS = [
  { id: "coral", slot: 0, color: "#ff6b5e" },
  { id: "sky", slot: 1, color: "#4cb4f5" },
  { id: "lime", slot: 2, color: "#8bd43a" },
  { id: "sun", slot: 3, color: "#ffc933" },
];

export const CHEFS: readonly ChefDef[] = deepFreeze(parseList(ChefDefSchema, RAW_CHEFS, "chef"));
export const SLOT_COLORS: readonly SlotColorDef[] = deepFreeze(
  parseList(SlotColorDefSchema, RAW_SLOT_COLORS, "slot colour"),
);
