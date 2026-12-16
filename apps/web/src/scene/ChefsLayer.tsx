// The match's chefs as renderer rigs, one per player: posed and animated from the frame bus every
// frame (allocation-free), with gestures from the hand events, "cook" for a moment after putting
// something into cookware, a dash puff and chop flecks on the rig's knife hits.
import type { LevelRuntime } from "@kc/game-core";
import {
  fxColorFor,
  INGREDIENT_IDS,
  type ChefActivity,
  type ChefRig,
  type FxBurstKind,
  type FxOptions,
  type IngredientId,
  type LevelView,
  type RendererKit,
  type Vec3Like,
} from "@kc/game-renderer";
import { Vector3, type Object3D } from "three";
import type { EntityView } from "../game/entityView";
import type { ChefFrame, RenderFrame } from "../game/runtime";
import { PLAYER_FLAG, type GameEvent, type MatchStartPlayer } from "../net/protocol";
import { createChefObject, type RigChefObject } from "./chefObject";

/** The renderer's suggested rule: a chef shows the "cook" activity this long after a place into cookware. */
export const COOK_ACTIVITY_SECONDS = 1.0;
/** How far ahead of the chef's centre the board it chops on is looked for, in tiles. */
const REACH = 0.8;
const COOKWARE: ReadonlySet<string> = new Set(["pot", "pan", "steamer"]);
const MAX_SLOTS = 4;

export interface ChefsLayerOptions {
  parent: Object3D;
  kit: RendererKit;
  players: readonly MatchStartPlayer[];
  level: LevelRuntime;
  levelView: LevelView;
  burst: (kind: FxBurstKind, at: Vec3Like, options?: FxOptions) => void;
}

interface Chef {
  readonly object: RigChefObject;
  cookLeft: number;
  dashing: boolean;
}

function isIngredient(def: string): def is IngredientId {
  return (INGREDIENT_IDS as readonly string[]).includes(def);
}

function placedIntoCookware(view: EntityView, itemId: number): boolean {
  const loc = view.items.get(itemId)?.loc;
  if (loc?.t !== "in") return false;
  const container = view.items.get(loc.item);
  return container !== undefined && COOKWARE.has(container.def);
}

export class ChefsLayer {
  private readonly options: ChefsLayerOptions;
  private readonly chefs: (Chef | null)[] = [];
  /** Places whose item was not yet in cookware in the view: checked again on the next snapshot. */
  private pending: { slot: number; itemId: number }[] = [];
  private readonly anchor = new Vector3();
  private readonly fleckOptions = { color: 0 };
  private disposed = false;

  constructor(options: ChefsLayerOptions) {
    this.options = options;
    for (let slot = 0; slot < MAX_SLOTS; slot++) this.chefs.push(null);
    for (const p of options.players) {
      if (p.slot < 0 || p.slot >= MAX_SLOTS || this.chefs[p.slot] !== null) continue;
      const object = createChefObject(options.kit, p.chefId, p.slot);
      object.root.visible = false;
      options.parent.add(object.root);
      this.chefs[p.slot] = { object, cookLeft: 0, dashing: false };
    }
  }

  rig(slot: number): ChefRig | null {
    return this.chefs[slot]?.object.rig ?? null;
  }

  /** Per frame: chefs in the frame are shown and animated, the others hidden. */
  update(frame: RenderFrame | null, dt: number, view: EntityView): void {
    if (this.disposed) return;
    for (let s = 0; s < MAX_SLOTS; s++) {
      const chef = this.chefs[s];
      if (chef === null || chef === undefined) continue;
      chef.object.root.visible = false;
      chef.cookLeft = Math.max(0, chef.cookLeft - (Number.isFinite(dt) && dt > 0 ? dt : 0));
    }
    if (frame === null) return;
    const chefs = frame.chefs;
    for (let i = 0; i < chefs.length; i++) {
      const c = chefs[i];
      const chef = c === undefined ? null : (this.chefs[c.slot] ?? null);
      if (c === undefined || chef === null) continue;
      this.drive(chef, c, dt, view);
    }
  }

  onEvents(events: readonly GameEvent[], view: EntityView): void {
    if (this.disposed) return;
    for (const e of events) {
      switch (e.e) {
        case "pickup":
          this.rig(e.slot)?.play("pickUp");
          break;
        case "place":
          this.rig(e.slot)?.play("putDown");
          if (placedIntoCookware(view, e.itemId)) this.startCooking(e.slot);
          else this.pending.push({ slot: e.slot, itemId: e.itemId });
          break;
        case "throw":
          this.rig(e.slot)?.play("throw");
          break;
        case "catch":
          this.rig(e.slot)?.play("catch");
          break;
        case "orderServed":
          this.rig(e.slot)?.play("serve");
          break;
        default:
          break;
      }
    }
  }

  /** After each applied snapshot: the places that came before their snapshot. */
  onApplied(view: EntityView): void {
    if (this.pending.length === 0) return;
    for (const p of this.pending) if (placedIntoCookware(view, p.itemId)) this.startCooking(p.slot);
    this.pending = [];
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (let s = 0; s < MAX_SLOTS; s++) {
      this.chefs[s]?.object.dispose();
      this.chefs[s] = null;
    }
    this.pending = [];
  }

  private startCooking(slot: number): void {
    const chef = this.chefs[slot];
    if (chef !== null && chef !== undefined) chef.cookLeft = COOK_ACTIVITY_SECONDS;
  }

  private drive(chef: Chef, c: ChefFrame, dt: number, view: EntityView): void {
    const root = chef.object.root;
    root.visible = true;
    const flags = c.flags;
    let activity: ChefActivity = "none";
    if ((flags & PLAYER_FLAG.chopping) !== 0) activity = "chop";
    else if ((flags & PLAYER_FLAG.washing) !== 0) activity = "wash";
    else if ((flags & PLAYER_FLAG.spraying) !== 0) activity = "spray";
    else if (chef.cookLeft > 0) activity = "cook";
    const events = chef.object.drive(c, dt, activity, view.heldBy(c.slot) !== null);
    const dashing = (flags & PLAYER_FLAG.dashing) !== 0;
    if (dashing && !chef.dashing) this.options.burst("dashPuff", root.position);
    chef.dashing = dashing;
    for (let i = 0; i < events.length; i++) {
      if (events[i]?.type === "chopHit") this.chopFlecks(c, view);
    }
  }

  /** Flecks at the board in front of the chef, in the colour of what is on it. */
  private chopFlecks(c: ChefFrame, view: EntityView): void {
    const { level, levelView, burst } = this.options;
    const tx = Math.floor(c.x + Math.cos(c.facing) * REACH);
    const ty = Math.floor(c.y + Math.sin(c.facing) * REACH);
    if (tx < 0 || ty < 0 || tx >= level.width || ty >= level.height) return;
    const id = level.stationIdAt[ty * level.width + tx] ?? 0;
    if (id === 0 || level.stations[id - 1]?.type !== "board") return;
    levelView.itemAnchor(id, this.anchor);
    const def = view.onStation(id)?.def;
    if (def !== undefined && isIngredient(def)) {
      this.fleckOptions.color = fxColorFor(def);
      burst("chopFlecks", this.anchor, this.fleckOptions);
    } else {
      burst("chopFlecks", this.anchor);
    }
  }
}
