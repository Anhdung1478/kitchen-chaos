import type { ModelRegistry } from "../registry.js";
import { createBoard } from "./board.js";
import { createCounter } from "./counter.js";
import { createCrate } from "./crate.js";
import { createDirtyReturn } from "./dirty-return.js";
import { createDishRack } from "./dish-rack.js";
import { createGrill } from "./grill.js";
import { createServingWindow } from "./serving-window.js";
import { createSink } from "./sink.js";
import { createStackStation } from "./stacks.js";
import { createStove } from "./stove.js";
import {
  createFloorTile,
  createGangplank,
  createGateTile,
  createPlankTile,
  createRoadTile,
  createWallTile,
  createWaterTile,
} from "./tiles.js";
import { createTrash } from "./trash.js";

/**
 * Every "station:<type>" and "tile:<type>" key, in template mode: built once per theme (and per crate ingredient, and per side on which a sink and its rack meet),
 * then cloned; clones share geometry and materials and own their dynamic children (heat, water, stacks, planks).
 */
export function registerStations(registry: ModelRegistry): void {
  const options = { replace: true, mode: "template" } as const;
  registry.register("station:counter", createCounter, options);
  registry.register("station:crate", createCrate, options);
  registry.register("station:board", createBoard, options);
  registry.register("station:stove", createStove, options);
  registry.register("station:grill", createGrill, options);
  registry.register("station:sink", createSink, options);
  registry.register("station:dish-rack", createDishRack, options);
  registry.register("station:plate-stack", (ctx) => createStackStation(ctx, "plate"), options);
  registry.register("station:bowl-stack", (ctx) => createStackStation(ctx, "bowl"), options);
  registry.register("station:dirty-return", createDirtyReturn, options);
  registry.register("station:serving-window", createServingWindow, options);
  registry.register("station:trash", createTrash, options);
  registry.register("tile:floor", createFloorTile, options);
  registry.register("tile:wall", createWallTile, options);
  registry.register("tile:water", createWaterTile, options);
  registry.register("tile:gangplank", createGangplank, options);
  registry.register("tile:road", createRoadTile, options);
  registry.register("tile:gate", createGateTile, options);
  registry.register("tile:plank", createPlankTile, options);
}
