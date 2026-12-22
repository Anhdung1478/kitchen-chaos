// A real match on game-core whose chefs stand where a test puts them, its snapshots and events fed
// to a real MatchRuntime in the server's order, one drawn frame per tick. Test-only: no production
// module imports this file.
import { getLevel } from "@kc/game-content";
import {
  buildSnapshot,
  commitSnapshot,
  createMatch,
  getPlayer,
  queueInput,
  TICK_DT,
  tickMatch,
  type MatchState,
} from "@kc/game-core";
import { SNAPSHOT_EVERY_TICKS, TICK_RATE } from "@kc/shared";
import type { GameEvent, InputMsg } from "../../net/protocol";
import { DEFAULT_BINDINGS } from "../bindings";
import { InputSampler } from "../inputSampler";
import { MatchRuntime, type RenderFrame } from "../runtime";
import { makeMatchStart, TEST_CHEF_IDS, TEST_USER_IDS } from "./snapshots";

type ChefSlot = 0 | 1;
/** Centre in tiles, facing as a byte (0 = right, 64 = down, 128 = left). */
export interface Stand {
  x: number;
  y: number;
  facing: number;
}

export class ThrowScene {
  readonly state: MatchState;
  readonly runtime: MatchRuntime;
  /** The server's events with their tick. */
  readonly events: { tick: number; event: GameEvent }[] = [];
  private readonly sampler: InputSampler;
  private readonly seq = [0, 0];
  private now = 1000;

  /** Slot `mine` (default 0) is the local player. */
  constructor(opts: { levelId?: string; mine?: ChefSlot } = {}) {
    const levelId = opts.levelId ?? "starter-kitchen";
    const mine = opts.mine ?? 0;
    this.mine = mine;
    this.state = createMatch({
      matchId: "00000000-0000-4000-8000-0000000000aa",
      level: getLevel(levelId),
      seed: 5,
      players: ([0, 1] as const).map((slot) => ({
        slot,
        userId: TEST_USER_IDS[slot],
        chefId: TEST_CHEF_IDS[slot],
        displayName: `Chef ${slot + 1}`,
      })),
    });
    while (this.state.phase === "countdown") tickMatch(this.state, TICK_DT);
    this.sampler = new InputSampler({ target: window, doc: document, bindings: DEFAULT_BINDINGS });
    this.runtime = new MatchRuntime({
      start: makeMatchStart({ levelId, keyframe: buildSnapshot(this.state, mine, true) }),
      myUserId: TEST_USER_IDS[mine],
      sampler: this.sampler,
      send: () => undefined,
      isConnected: () => true,
      requestResync: () => {
        throw new Error("the view asked for a resync");
      },
      nowMs: () => this.now,
    });
    commitSnapshot(this.state);
  }

  readonly mine: ChefSlot;

  stand(slot: ChefSlot, at: Stand): void {
    Object.assign(this.body(slot), { ...at, vx: 0, vy: 0 });
  }

  /** The chef takes a new item from the first crate it can stand in front of; returns its id. */
  takeFromCrate(slot: ChefSlot): number {
    const crate = this.state.level.stations.find((s) => s.type === "crate" && s.y === 1);
    if (crate === undefined) throw new Error("no crate in the top row");
    this.stand(slot, { x: crate.x + 0.5, y: crate.y + 1.4, facing: 192 });
    this.tick({ [slot]: { interact: true } });
    const id = getPlayer(this.state, slot)?.heldItemId;
    if (id === null || id === undefined) throw new Error("the crate gave nothing");
    for (let i = 0; i < 10; i++) this.tick(); // until it is seen in the hands
    return id;
  }

  /** One server tick, its messages, and one drawn frame. */
  tick(presses: { [slot: number]: Partial<InputMsg> } = {}): RenderFrame {
    this.tickHidden(presses);
    return this.runtime.frame(this.now);
  }

  /** One server tick and its messages in a hidden tab: nothing is drawn. */
  tickHidden(presses: { [slot: number]: Partial<InputMsg> } = {}): void {
    for (const slot of [0, 1] as const) {
      const press = presses[slot];
      if (press === undefined) continue;
      this.seq[slot]! += 1;
      queueInput(this.state, slot, { seq: this.seq[slot]!, mx: 0, my: 0, prep: false, ...press });
    }
    this.now += 1000 / TICK_RATE;
    const events = tickMatch(this.state, TICK_DT);
    for (const event of events) this.events.push({ tick: this.state.tick, event });
    if (events.length > 0) this.runtime.onEvents(events);
    if (this.state.tick % SNAPSHOT_EVERY_TICKS === 0) {
      this.runtime.onSnapshot(buildSnapshot(this.state, this.mine, false));
      commitSnapshot(this.state);
    }
  }

  dispose(): void {
    this.runtime.dispose();
    this.sampler.detach();
  }

  /** The server's chef, to be put where a test wants it. */
  body(slot: ChefSlot) {
    const p = getPlayer(this.state, slot);
    if (p === null) throw new Error(`no chef in slot ${slot}`);
    return p.body;
  }
}
