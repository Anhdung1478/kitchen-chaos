// The kitchen scene with the renderer's models: the level, the chefs' rigs, the effects, the items
// and what the stations show. Objects are made and changed imperatively: snapshot changes drive the
// layers through the runtime's listeners, and one useFrame poses chefs and flying items from the
// frame bus without React renders or allocations. Everything is disposed on unmount (the canvas is
// keyed on the match generation, so a new match remounts it).
import { getRecipe, type RecipeId } from "@kc/game-content";
import { createFxSystem, type FxSystem, type LevelView, type RendererKit } from "@kc/game-renderer";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef, type JSX } from "react";
import { Group, type Object3D } from "three";
import { playSound, setLoop } from "../game/audioBridge";
import type { ApplyResult, EntityView } from "../game/entityView";
import type { MatchRuntime, RenderFrame } from "../game/runtime";
import { CameraRig } from "./CameraRig";
import { ChefsLayer } from "./ChefsLayer";
import { effectsForEvents, nearestStationOfType } from "./effectsForEvents";
import { EnvironmentLayer } from "./environmentLayer";
import { latestFrame } from "./frameBus";
import { gangplankLook } from "./gangplank";
import { ItemLayer } from "./ItemLayer";
import { useRendererKit } from "./kit";
import { useLevelStatic } from "./LevelStatic";
import { levelViewLookup, registerSceneLookup } from "./sceneLookup";
import { StationLayer } from "./StationLayer";

export interface Kitchen {
  readonly items: ItemLayer;
  readonly chefs: ChefsLayer;
  readonly fx: FxSystem;
  /** Per frame: chefs, the level's mechanics, then flying items. */
  frame(frame: RenderFrame | null, dt: number): void;
  dispose(): void;
}

const NOWHERE = { x: Number.NaN, y: Number.NaN, z: Number.NaN };

/** Every item of the view as added: the first sync of a scene mounted mid-match. */
function everythingAdded(view: EntityView): ApplyResult {
  return {
    applied: true,
    full: true,
    inconsistent: null,
    newlyInconsistent: false,
    itemsAdded: [...view.items.keys()],
    itemsRemoved: [],
    itemsChanged: [],
    stationsChanged: [...view.stations.keys()],
    ordersChanged: false,
    envChanged: true,
    hudChanged: false,
  };
}

/** Builds the dynamic part of the kitchen on a built level and wires it to the runtime. */
export function mountKitchen(
  kit: RendererKit,
  parent: Object3D,
  runtime: MatchRuntime,
  levelView: LevelView,
): Kitchen {
  const view = runtime.view;
  const root = new Group();
  root.name = "kitchen";
  parent.add(root);

  const chefs = new ChefsLayer({
    parent: root,
    kit,
    players: runtime.start.players,
    level: runtime.level,
    levelView,
    carrying: (slot) => runtime.carrying(slot),
    burst: (kind, at, options) => fx.burst(kind, at, options),
    loop: (kind, at, options) => fx.loop(kind, at, options),
  });
  // Once per level, after the rigs.
  const fx = createFxSystem(kit, { seed: runtime.start.seed });
  parent.add(fx.root);

  const itemsRoot = new Group();
  itemsRoot.name = "items";
  root.add(itemsRoot);
  const menu = runtime.level.def.menu.map((id: RecipeId) => getRecipe(id));
  const items = new ItemLayer(itemsRoot, kit, levelView, menu, (id) => runtime.inFlight(id));
  const stations = new StationLayer(levelView, fx, setLoop, kit);
  const environment = new EnvironmentLayer(runtime, levelView, fx, stations, {
    play: playSound,
    loop: setLoop,
  });
  const rigOf = (slot: number) => chefs.rig(slot);

  const stationIds = new Set(levelView.layout.stations.map((s) => s.id));
  const anchor = (id: number) => (stationIds.has(id) ? levelView.itemAnchor(id) : NOWHERE);

  // Drawn at the tick the local prediction is at (the server's phase for the input just sent). A
  // steady look is applied once, when it changes; during the warning the renderer rocks the planks
  // and blinks the lamps from its clock, so the view is driven on every frame until it ends (a
  // gameplay signal: reduced motion does not stop it).
  const lookAt = gangplankLook(runtime.level);
  let plankExtension = -1;
  let plankWarning = false;
  const showGangplank = (): void => {
    const env = view.env.get("gangplank");
    if (env === undefined) return;
    const tick = Math.max(view.tick, runtime.predictor?.predictedTick() ?? 0);
    const v = lookAt(env, tick);
    if (v === null) return;
    if (!v.warning && v.extension === plankExtension && !plankWarning) return;
    plankExtension = v.extension;
    plankWarning = v.warning;
    levelView.setGangplank(v.extension, v.warning);
  };

  items.sync(view, everythingAdded(view), rigOf);
  stations.sync(view);
  showGangplank();

  const unsubscribe = runtime.subscribe({
    onApplied(r) {
      if (!r.applied) return;
      const itemsMoved =
        r.itemsAdded.length > 0 || r.itemsRemoved.length > 0 || r.itemsChanged.length > 0;
      if (itemsMoved) items.sync(view, r, rigOf);
      if (itemsMoved || r.stationsChanged.length > 0) stations.sync(view);
      chefs.onApplied(view);
      showGangplank();
    },
    onEvents(events) {
      for (const call of effectsForEvents(events, view, anchor)) {
        fx.burst(call.burst, call.at, call.color === undefined ? undefined : { color: call.color });
      }
      for (const e of events) {
        if (e.e === "trash") {
          const trashId = nearestStationOfType(view, e.slot, "trash");
          if (trashId !== null) stations.triggerTrash(trashId);
        }
      }
      chefs.onEvents(events, view);
    },
  });

  let disposed = false;
  return {
    items,
    chefs,
    fx,
    frame(frame, dt) {
      if (disposed) return;
      chefs.update(frame, dt, view);
      stations.update(dt);
      showGangplank();
      if (frame === null) return;
      environment.update(frame);
      items.update(frame);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      unsubscribe();
      items.dispose();
      environment.dispose();
      stations.dispose();
      chefs.dispose();
      fx.dispose();
      root.removeFromParent();
    },
  };
}

/**
 * The level (LevelStatic), the camera framed on its bounds, and the dynamic kitchen. One useFrame at
 * the default priority: RuntimeDriver (priority −1) has already published the frame and advanced
 * the kit.
 */
export function KitchenScene({
  runtime,
  onLevelView,
}: {
  runtime: MatchRuntime;
  /** Told the built level (null while there is none), for the lighting's shadow fit. */
  onLevelView?: (view: LevelView | null) => void;
}): JSX.Element {
  const kit = useRendererKit();
  const scene = useThree((s) => s.scene);
  const levelView = useLevelStatic(kit, scene, runtime.level);
  const kitchen = useRef<Kitchen | null>(null);
  useEffect(() => {
    onLevelView?.(levelView);
  }, [onLevelView, levelView]);
  useEffect(() => {
    if (levelView === null) return;
    const made = mountKitchen(kit, scene, runtime, levelView);
    kitchen.current = made;
    // The target highlight and the world labels find stations and items through this lookup.
    const offLookup = registerSceneLookup(
      levelViewLookup(levelView, (id) => made.items.objectFor(id)),
      1,
    );
    return () => {
      kitchen.current = null;
      offLookup();
      made.dispose();
    };
  }, [kit, scene, runtime, levelView]);
  useFrame((_, dt) => {
    kitchen.current?.frame(latestFrame(), dt);
  });
  return <>{levelView === null ? null : <CameraRig bounds={levelView.bounds} />}</>;
}
