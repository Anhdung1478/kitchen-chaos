import { deepFreeze } from "./freeze";
import {
  MapSymbolDefSchema,
  StationTypeDefSchema,
  parseEntry,
  type MapSymbolDef,
  type StationType,
  type StationTypeDef,
} from "./schema";

const RAW_STATION_TYPES: Record<StationType, { holdsItem: boolean; flammable: boolean }> = {
  counter: { holdsItem: true, flammable: true },
  crate: { holdsItem: true, flammable: false },
  board: { holdsItem: true, flammable: true },
  stove: { holdsItem: true, flammable: true },
  grill: { holdsItem: true, flammable: true },
  sink: { holdsItem: false, flammable: false },
  "dish-rack": { holdsItem: false, flammable: false },
  // Not for any item: only the last clean dish of the stack once food is on it.
  "plate-stack": { holdsItem: true, flammable: false },
  "bowl-stack": { holdsItem: true, flammable: false },
  "dirty-return": { holdsItem: false, flammable: false },
  "serving-window": { holdsItem: false, flammable: false },
  trash: { holdsItem: false, flammable: false },
};

const RAW_MAP_SYMBOLS: Record<string, unknown> = {
  "#": { kind: "tile", tile: "wall" },
  ".": { kind: "tile", tile: "floor" },
  "~": { kind: "tile", tile: "water" },
  "=": { kind: "tile", tile: "gangplank" },
  ":": { kind: "tile", tile: "road" },
  H: { kind: "tile", tile: "gate" },
  "+": { kind: "tile", tile: "plank" },
  "1": { kind: "spawn", spawnIndex: 0 },
  "2": { kind: "spawn", spawnIndex: 1 },
  "3": { kind: "spawn", spawnIndex: 2 },
  "4": { kind: "spawn", spawnIndex: 3 },
  C: { kind: "station", station: "counter" },
  X: { kind: "station", station: "counter", extinguisher: true },
  B: { kind: "station", station: "board" },
  U: { kind: "station", station: "stove", cookware: "pot" },
  F: { kind: "station", station: "stove", cookware: "pan" },
  M: { kind: "station", station: "stove", cookware: "steamer" },
  S: { kind: "station", station: "stove" },
  G: { kind: "station", station: "grill" },
  K: { kind: "station", station: "sink" },
  R: { kind: "station", station: "dish-rack" },
  P: { kind: "station", station: "plate-stack" },
  W: { kind: "station", station: "bowl-stack" },
  D: { kind: "station", station: "dirty-return" },
  O: { kind: "station", station: "serving-window" },
  T: { kind: "station", station: "trash" },
};

export const MAP_SYMBOLS: Readonly<Record<string, MapSymbolDef>> = deepFreeze(
  Object.fromEntries(
    Object.entries(RAW_MAP_SYMBOLS).map(([c, raw]) => [
      c,
      parseEntry(MapSymbolDefSchema, raw, `map symbol "${c}"`),
    ]),
  ),
);

export const STATION_TYPES: Readonly<Record<StationType, StationTypeDef>> = deepFreeze(
  Object.fromEntries(
    Object.entries(RAW_STATION_TYPES).map(([type, flags]) => [
      type,
      parseEntry(
        StationTypeDefSchema,
        { type, nameKey: `station.${type}`, ...flags },
        `station type "${type}"`,
      ),
    ]),
  ) as Record<StationType, StationTypeDef>,
);
