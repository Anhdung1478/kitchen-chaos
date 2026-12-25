// The local chef's action prompt and the aim of a throw, from game-core's promptFor and throwAimFor (the
// server's own targeting, rules table and flight) on the runtime's snapshot tables and the predicted body. promptFor allocates a little, so
// it runs only when the snapshot or the chef's position or facing changed; the input is reused.
import { getRecipe, type RecipeDef } from "@kc/game-content";
import {
  promptFor,
  SECOND_PRESS_TICKS,
  throwAimFor,
  type ChefBody,
  type FlightEnd,
  type Prompt,
  type SnapViewInput,
  type TilePos,
} from "@kc/game-core";
import { isOut } from "../game/coreAdapter";
import type { MatchRuntime } from "../game/runtime";

export type PromptSource = Pick<MatchRuntime, "level" | "view" | "mySlot" | "predictor" | "phase">;

export class PromptTracker {
  private readonly src: PromptSource;
  private readonly input: SnapViewInput | null;
  /** SnapViewInput.fires: the burning floor tiles of the view, filled again with every recompute. */
  private readonly fires: TilePos[] = [];
  private last: Prompt | null = null;
  /**
   * How a throw made now would end, as of the last update; null when I hold nothing to throw, and
   * whenever there is no prompt.
   */
  throwAim: FlightEnd | null = null;
  private stale = true;
  /** The item my chef held at the last update; undefined before the first one. */
  private heldId: number | null | undefined = undefined;
  /** Tick of the snapshot that brought it: never before the server's own time of the take. */
  private heldSince = Number.NEGATIVE_INFINITY;
  private tick = -1;
  private x = Number.NaN;
  private y = Number.NaN;
  private facing = Number.NaN;

  constructor(src: PromptSource) {
    this.src = src;
    const predictor = src.predictor;
    // The level's menu in menu order, built once (SnapViewInput.menu is a mutable array).
    const menu: RecipeDef[] = src.level.def.menu.map((id) => getRecipe(id));
    this.input =
      predictor === null || src.mySlot < 0
        ? null
        : {
            slot: src.mySlot as SnapViewInput["slot"],
            body: predictor.current as ChefBody,
            level: src.level,
            items: src.view.itemSnaps,
            stations: src.view.stationSnaps,
            menu,
            fires: this.fires,
            justTook: false,
          };
  }

  /** Forces the next update to recompute (a snapshot was applied). */
  invalidate(): void {
    this.stale = true;
  }

  /**
   * The prompt now, or null when nothing may be shown: no chef of mine (spectating or removed) or a
   * knocked-out one, the countdown, or the match over.
   */
  update(): Prompt | null {
    const { src, input } = this;
    const predictor = src.predictor;
    const me = src.view.players.get(src.mySlot);
    if (
      input === null ||
      predictor === null ||
      src.phase !== "playing" ||
      me === undefined ||
      isOut(me)
    ) {
      this.last = null;
      this.throwAim = null;
      this.stale = true;
      return null;
    }
    const body = predictor.current;
    const tick = src.view.tick;
    if (
      !this.stale &&
      tick === this.tick &&
      body.x === this.x &&
      body.y === this.y &&
      body.facing === this.facing
    ) {
      return this.last;
    }
    this.stale = false;
    this.tick = tick;
    this.x = body.x;
    this.y = body.y;
    this.facing = body.facing;
    const heldId = src.view.heldBy(src.mySlot)?.id ?? null;
    if (heldId !== this.heldId) {
      // Held from the start (the match was joined again): taken long ago.
      if (this.heldId !== undefined) this.heldSince = tick;
      this.heldId = heldId;
    }
    input.justTook = tick - this.heldSince < SECOND_PRESS_TICKS;
    input.body = body as ChefBody;
    input.items = src.view.itemSnaps;
    input.stations = src.view.stationSnaps;
    this.fires.length = 0;
    for (const fire of src.view.floorFires.values()) this.fires.push(fire);
    this.last = promptFor(input);
    this.throwAim = throwAimFor({ ...input, chefs: src.view.players.values() });
    return this.last;
  }
}
